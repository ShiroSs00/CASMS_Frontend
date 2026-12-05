import { useRef, useState, type FormEvent } from 'react'
import { Badge, Button, Empty, Field, Modal, Notice, Panel } from '@/shared/ui'
import controls from '@/shared/ui/Controls.module.css'
import { supplierV3Api } from '../api/supplier-v3-api'
import {
  canRenewContract,
  contractStatusTone,
  ENGAGEMENT_LABELS,
  formatContractStatus,
  formatEngagement,
  formatIsoDate,
  formatSupplierV3Error,
  groupContractsByCode,
  nextDayIso,
  todayVietnamIso,
  type SupplierClassificationDto,
  type SupplierContractDto,
  type SupplierEngagement,
} from '../model/supplier-v3'
import styles from './SupplierOperations.module.css'

export function SupplierContractsPanel({
  supplierId,
  classification,
  contracts,
  canUpdate,
  onReload,
  onOpenOfferings,
}: {
  supplierId: string
  classification: SupplierClassificationDto
  contracts: SupplierContractDto[]
  canUpdate: boolean
  onReload: () => Promise<void> | void
  onOpenOfferings: (contractId: string) => void
}) {
  const [createOpen, setCreateOpen] = useState(false)
  const [activateTarget, setActivateTarget] = useState<SupplierContractDto | null>(null)
  const [renewTarget, setRenewTarget] = useState<SupplierContractDto | null>(null)

  const [createDraft, setCreateDraft] = useState({
    code: '',
    engagementType: (classification.engagementType ?? 'LONG_TERM') as SupplierEngagement,
    validFrom: '',
    validTo: '',
    terms: '',
  })
  const [activateDraft, setActivateDraft] = useState({
    signedOn: todayVietnamIso(),
    documentRef: '',
  })
  const [renewDraft, setRenewDraft] = useState({
    engagementType: (classification.engagementType ?? 'LONG_TERM') as SupplierEngagement,
    validFrom: '',
    validTo: '',
    terms: '',
  })

  const [busy, setBusy] = useState(false)
  const [panelError, setPanelError] = useState<string | null>(null)
  const [panelSuccess, setPanelSuccess] = useState<string | null>(null)
  const [modalError, setModalError] = useState<string | null>(null)
  const inFlight = useRef(false)

  const grouped = groupContractsByCode(contracts)
  const supplierReadyForActivation =
    classification.status === 'ACTIVE' && classification.verificationStatus === 'VERIFIED'

  const openCreateModal = () => {
    setModalError(null)
    setCreateDraft({
      code: '',
      engagementType: classification.engagementType ?? 'LONG_TERM',
      validFrom: '',
      validTo: '',
      terms: '',
    })
    setCreateOpen(true)
  }

  const openActivateModal = (contract: SupplierContractDto) => {
    setModalError(null)
    setActivateDraft({
      signedOn: todayVietnamIso(),
      documentRef: contract.documentRef ?? '',
    })
    setActivateTarget(contract)
  }

  const openRenewModal = (contract: SupplierContractDto) => {
    setModalError(null)
    setRenewDraft({
      engagementType: contract.engagementType ?? classification.engagementType ?? 'LONG_TERM',
      validFrom: nextDayIso(contract.validTo),
      validTo: '',
      terms: contract.terms ?? '',
    })
    setRenewTarget(contract)
  }

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault()
    if (!canUpdate || inFlight.current) return
    if (!createDraft.code.trim() || !createDraft.validFrom || !createDraft.validTo || !createDraft.terms.trim()) {
      setModalError('Vui lòng nhập đầy đủ mã hợp đồng, ngày hiệu lực và điều khoản.')
      return
    }
    if (createDraft.validTo < createDraft.validFrom) {
      setModalError('Ngày kết thúc phải từ ngày bắt đầu trở đi.')
      return
    }

    setModalError(null)
    setPanelError(null)
    setPanelSuccess(null)
    setBusy(true)
    inFlight.current = true
    try {
      const created = await supplierV3Api.createContract(supplierId, {
        code: createDraft.code.trim(),
        engagementType: createDraft.engagementType,
        validFrom: createDraft.validFrom,
        validTo: createDraft.validTo,
        terms: createDraft.terms.trim(),
      })
      await onReload()
      setCreateOpen(false)
      setPanelSuccess(
        `Đã tạo hợp đồng nháp ${created.code} (phiên bản v${created.version}). Tiếp tục bổ sung offering trước khi kích hoạt.`,
      )
    } catch (err: unknown) {
      setModalError(formatSupplierV3Error(err, 'Không thể tạo hợp đồng bản nháp.'))
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  const handleActivate = async (event: FormEvent) => {
    event.preventDefault()
    if (!canUpdate || !activateTarget || inFlight.current) return
    if (!activateDraft.signedOn || !activateDraft.documentRef.trim()) {
      setModalError('Nhập ngày ký thực tế và số/tham chiếu chứng từ hợp đồng đã ký.')
      return
    }

    setModalError(null)
    setPanelError(null)
    setPanelSuccess(null)
    setBusy(true)
    inFlight.current = true
    try {
      const activated = await supplierV3Api.activateContract(supplierId, activateTarget.contractId, {
        signedOn: activateDraft.signedOn,
        documentRef: activateDraft.documentRef.trim(),
      })
      await onReload()
      setActivateTarget(null)
      setPanelSuccess(
        `Đã kích hoạt hợp đồng ${activated.code} (v${activated.version}) theo chứng từ ${activated.documentRef ?? activateDraft.documentRef}.`,
      )
    } catch (err: unknown) {
      setModalError(formatSupplierV3Error(err, 'Không thể kích hoạt hợp đồng.'))
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  const handleRenew = async (event: FormEvent) => {
    event.preventDefault()
    if (!canUpdate || !renewTarget || inFlight.current) return
    if (!renewDraft.validFrom || !renewDraft.validTo || !renewDraft.terms.trim()) {
      setModalError('Nhập đầy đủ thời hạn gia hạn và điều khoản hợp đồng mới.')
      return
    }
    if (renewDraft.validFrom <= renewTarget.validTo) {
      setModalError(
        `Ngày bắt đầu phiên bản gia hạn phải sau ngày kết thúc phiên bản trước (${formatIsoDate(renewTarget.validTo)}).`,
      )
      return
    }
    if (renewDraft.validTo < renewDraft.validFrom) {
      setModalError('Ngày kết thúc phải từ ngày bắt đầu trở đi.')
      return
    }

    setModalError(null)
    setPanelError(null)
    setPanelSuccess(null)
    setBusy(true)
    inFlight.current = true
    try {
      const renewed = await supplierV3Api.renewContract(supplierId, renewTarget.contractId, {
        engagementType: renewDraft.engagementType,
        validFrom: renewDraft.validFrom,
        validTo: renewDraft.validTo,
        terms: renewDraft.terms.trim(),
      })
      await onReload()
      setRenewTarget(null)
      setPanelSuccess(
        `Đã tạo phiên bản gia hạn ${renewed.code} (v${renewed.version}) ở trạng thái Bản nháp. Hãy bổ sung offering cho phiên bản mới trước khi kích hoạt.`,
      )
    } catch (err: unknown) {
      setModalError(formatSupplierV3Error(err, 'Không thể tạo phiên bản gia hạn hợp đồng.'))
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  return (
    <div className={styles.tabPanel}>
      <Panel
        title="Hợp đồng cung ứng và lịch sử phiên bản"
        subtitle="Quản lý vòng đời hợp đồng nháp, kích hoạt theo chứng từ đã ký và gia hạn phiên bản kế tiếp."
      >
        <div className={styles.toolbarCompact} style={{ marginBottom: 'var(--space-4)' }}>
          <div className={styles.subtext}>
            Tổng số phiên bản hợp đồng: <strong>{contracts.length}</strong> · Nhóm mã hợp đồng:{' '}
            <strong>{grouped.length}</strong>
          </div>
          {canUpdate && (
            <Button onClick={openCreateModal}>Tạo hợp đồng bản nháp</Button>
          )}
        </div>

        {!supplierReadyForActivation && (
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <Notice tone="warning" title="Nhà cung cấp chưa đủ điều kiện kích hoạt hợp đồng">
              Bạn vẫn có thể tạo hợp đồng bản nháp và cấu hình offering, nhưng chỉ có thể kích hoạt khi nhà cung cấp ở
              trạng thái Đang hoạt động và Đã xác minh.
            </Notice>
          </div>
        )}

        {panelError && (
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <Notice tone="error" title="Thao tác hợp đồng chưa thành công">
              {panelError}
            </Notice>
          </div>
        )}

        {panelSuccess && (
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <Notice tone="success" title="Đã cập nhật hợp đồng">
              {panelSuccess}
            </Notice>
          </div>
        )}

        {grouped.length === 0 ? (
          <Empty title="Chưa có hợp đồng cung ứng">
            <p className={styles.subtext}>
              Tạo hợp đồng bản nháp để khai báo thời hạn, điều khoản và phạm vi cung ứng của đối tác.
            </p>
            {canUpdate && (
              <div style={{ marginTop: 'var(--space-3)' }}>
                <Button onClick={openCreateModal}>Tạo hợp đồng bản nháp</Button>
              </div>
            )}
          </Empty>
        ) : (
          <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
            {grouped.map((group) => (
              <section key={group.code} className={styles.timelineGroup} aria-label={`Hợp đồng ${group.code}`}>
                <div className={styles.timelineGroupHeader}>
                  <div>
                    <strong className={styles.mono}>{group.code}</strong>
                    <div className={styles.subtext}>
                      {group.versions.length} phiên bản · Mới nhất: v{group.latestVersion}
                    </div>
                  </div>
                  <Badge
                    label={formatContractStatus(group.versions[0]?.status ?? '')}
                    tone={contractStatusTone(group.versions[0]?.status ?? '')}
                  />
                </div>

                <ol className={styles.timelineList}>
                  {group.versions.map((contract) => {
                    const isDraft = contract.status === 'DRAFT'
                    const isActive = contract.status === 'ACTIVE'
                    const renewable = canRenewContract(contract, contracts)
                    const itemClass = isActive
                      ? `${styles.timelineItem} ${styles.timelineItemActive}`
                      : isDraft
                        ? `${styles.timelineItem} ${styles.timelineItemDraft}`
                        : styles.timelineItem

                    return (
                      <li key={contract.contractId} className={itemClass}>
                        <div className={styles.timelineItemHeader}>
                          <div className={styles.metaStrip}>
                            <strong>Phiên bản v{contract.version}</strong>
                            <Badge
                              label={formatContractStatus(contract.status)}
                              tone={contractStatusTone(contract.status)}
                            />
                            <Badge
                              label={formatEngagement(contract.engagementType)}
                              tone={contract.engagementType ? 'neutral' : 'warning'}
                            />
                            {contract.previousContractId && (
                              <span className={styles.subtext}>Gia hạn từ phiên bản trước</span>
                            )}
                          </div>

                          <div className={styles.actionRow}>
                            <Button
                              tone="secondary"
                              size="compact"
                              onClick={() => onOpenOfferings(contract.contractId)}
                            >
                              Xem offering
                            </Button>
                            {canUpdate && isDraft && (
                              <Button
                                size="compact"
                                disabled={!supplierReadyForActivation}
                                title={
                                  !supplierReadyForActivation
                                    ? 'Nhà cung cấp cần đang hoạt động và đã xác minh trước khi kích hoạt.'
                                    : undefined
                                }
                                onClick={() => openActivateModal(contract)}
                              >
                                Kích hoạt hợp đồng
                              </Button>
                            )}
                            {canUpdate && renewable && (
                              <Button
                                tone="secondary"
                                size="compact"
                                onClick={() => openRenewModal(contract)}
                              >
                                Gia hạn phiên bản mới
                              </Button>
                            )}
                          </div>
                        </div>

                        <div className={styles.timelineMeta}>
                          <span>
                            Hiệu lực: <strong>{formatIsoDate(contract.validFrom)}</strong> –{' '}
                            <strong>{formatIsoDate(contract.validTo)}</strong>
                          </span>
                          {contract.signedOn && (
                            <span>
                              Ngày ký: <strong>{formatIsoDate(contract.signedOn)}</strong>
                            </span>
                          )}
                          {contract.documentRef && (
                            <span>
                              Chứng từ: <strong className={styles.mono}>{contract.documentRef}</strong>
                            </span>
                          )}
                        </div>

                        {contract.terms && <p className={styles.termsBox}>{contract.terms}</p>}
                      </li>
                    )
                  })}
                </ol>
              </section>
            ))}
          </div>
        )}
      </Panel>

      {/* Modal: Tạo hợp đồng bản nháp */}
      {createOpen && (
      <Modal
        title="Tạo hợp đồng bản nháp"
        busy={busy}
        onClose={() => !busy && setCreateOpen(false)}
      >
        <form onSubmit={handleCreate} className={styles.modalBody}>
          {modalError && (
            <Notice tone="error" title="Không thể tạo hợp đồng">
              {modalError}
            </Notice>
          )}
          <div className={styles.formGrid}>
            <Field htmlFor="contract-code" label="Mã hợp đồng *" hint="Ví dụ: HD-BP-2027-01 (tối đa 80 ký tự)">
              <input
                id="contract-code"
                className={controls.input}
                maxLength={80}
                value={createDraft.code}
                onChange={(e) => setCreateDraft((d) => ({ ...d, code: e.target.value }))}
                required
              />
            </Field>
            <Field htmlFor="contract-engagement" label="Hình thức hợp tác *">
              <select
                id="contract-engagement"
                className={controls.select}
                value={createDraft.engagementType}
                onChange={(e) =>
                  setCreateDraft((d) => ({ ...d, engagementType: e.target.value as SupplierEngagement }))
                }
              >
                <option value="LONG_TERM">{ENGAGEMENT_LABELS.LONG_TERM}</option>
                <option value="SHORT_TERM">{ENGAGEMENT_LABELS.SHORT_TERM}</option>
              </select>
            </Field>
            <Field htmlFor="contract-valid-from" label="Hiệu lực từ ngày *">
              <input
                id="contract-valid-from"
                type="date"
                className={controls.input}
                value={createDraft.validFrom}
                onChange={(e) => setCreateDraft((d) => ({ ...d, validFrom: e.target.value }))}
                required
              />
            </Field>
            <Field htmlFor="contract-valid-to" label="Hiệu lực đến ngày *">
              <input
                id="contract-valid-to"
                type="date"
                className={controls.input}
                value={createDraft.validTo}
                onChange={(e) => setCreateDraft((d) => ({ ...d, validTo: e.target.value }))}
                required
              />
            </Field>
            <div className={styles.fullSpan}>
              <Field htmlFor="contract-terms" label="Điều khoản hợp đồng *">
                <textarea
                  id="contract-terms"
                  className={controls.textarea}
                  rows={4}
                  value={createDraft.terms}
                  onChange={(e) => setCreateDraft((d) => ({ ...d, terms: e.target.value }))}
                  required
                />
              </Field>
            </div>
          </div>
          <div className={styles.actionRowEnd}>
            <Button tone="secondary" data-overlay-dismiss onClick={() => setCreateOpen(false)} disabled={busy}>
              Hủy
            </Button>
            <Button type="submit" busy={busy}>
              Tạo bản nháp
            </Button>
          </div>
        </form>
      </Modal>
      )}

      {/* Modal: Kích hoạt hợp đồng */}
      {activateTarget && (
      <Modal
        title={`Kích hoạt hợp đồng ${activateTarget.code} (v${activateTarget.version})`}
        busy={busy}
        onClose={() => !busy && setActivateTarget(null)}
      >
        <form onSubmit={handleActivate} className={styles.modalBody}>
          <Notice tone="info" title="Xác nhận chứng từ đã ký thực tế">
            Chỉ nhập ngày ký và mã chứng từ đã ký thực tế. Hệ thống không giả lập chữ ký và sẽ kiểm tra nhà cung cấp
            đang hoạt động, đã xác minh cùng đầy đủ offering hợp lệ trước khi kích hoạt.
          </Notice>
          {modalError && (
            <Notice tone="error" title="Chưa thể kích hoạt hợp đồng">
              {modalError}
            </Notice>
          )}
          <div className={styles.formGrid}>
            <Field htmlFor="activate-signed-on" label="Ngày ký thực tế *" hint="Không vượt quá ngày hiện tại">
              <input
                id="activate-signed-on"
                type="date"
                className={controls.input}
                value={activateDraft.signedOn}
                onChange={(e) => setActivateDraft((d) => ({ ...d, signedOn: e.target.value }))}
                required
              />
            </Field>
            <Field htmlFor="activate-doc-ref" label="Số / tham chiếu chứng từ đã ký *" hint="Ví dụ: HD-2026-001">
              <input
                id="activate-doc-ref"
                className={controls.input}
                maxLength={2000}
                value={activateDraft.documentRef}
                onChange={(e) => setActivateDraft((d) => ({ ...d, documentRef: e.target.value }))}
                required
              />
            </Field>
          </div>
          <div className={styles.actionRowEnd}>
            <Button tone="secondary" data-overlay-dismiss onClick={() => setActivateTarget(null)} disabled={busy}>
              Đóng
            </Button>
            <Button type="submit" busy={busy}>
              Xác nhận kích hoạt
            </Button>
          </div>
        </form>
      </Modal>
      )}

      {/* Modal: Gia hạn hợp đồng */}
      {renewTarget && (
      <Modal
        title={`Gia hạn hợp đồng ${renewTarget.code} từ v${renewTarget.version}`}
        busy={busy}
        onClose={() => !busy && setRenewTarget(null)}
      >
        <form onSubmit={handleRenew} className={styles.modalBody}>
          {renewTarget && (
            <Notice tone="info" title="Phiên bản gia hạn mới">
              Phiên bản v{renewTarget.version + 1} sẽ được tạo ở trạng thái Bản nháp và liên kết với phiên bản v
              {renewTarget.version} (hết hạn {formatIsoDate(renewTarget.validTo)}). Sau khi tạo, hãy bổ sung offering
              cho phiên bản mới.
            </Notice>
          )}
          {modalError && (
            <Notice tone="error" title="Không thể gia hạn hợp đồng">
              {modalError}
            </Notice>
          )}
          <div className={styles.formGrid}>
            <Field htmlFor="renew-engagement" label="Hình thức hợp tác *">
              <select
                id="renew-engagement"
                className={controls.select}
                value={renewDraft.engagementType}
                onChange={(e) =>
                  setRenewDraft((d) => ({ ...d, engagementType: e.target.value as SupplierEngagement }))
                }
              >
                <option value="LONG_TERM">{ENGAGEMENT_LABELS.LONG_TERM}</option>
                <option value="SHORT_TERM">{ENGAGEMENT_LABELS.SHORT_TERM}</option>
              </select>
            </Field>
            <div />
            <Field
              htmlFor="renew-valid-from"
              label="Hiệu lực từ ngày *"
              hint={renewTarget ? `Phải sau ${formatIsoDate(renewTarget.validTo)}` : undefined}
            >
              <input
                id="renew-valid-from"
                type="date"
                className={controls.input}
                value={renewDraft.validFrom}
                onChange={(e) => setRenewDraft((d) => ({ ...d, validFrom: e.target.value }))}
                required
              />
            </Field>
            <Field htmlFor="renew-valid-to" label="Hiệu lực đến ngày *">
              <input
                id="renew-valid-to"
                type="date"
                className={controls.input}
                value={renewDraft.validTo}
                onChange={(e) => setRenewDraft((d) => ({ ...d, validTo: e.target.value }))}
                required
              />
            </Field>
            <div className={styles.fullSpan}>
              <Field htmlFor="renew-terms" label="Điều khoản gia hạn *">
                <textarea
                  id="renew-terms"
                  className={controls.textarea}
                  rows={4}
                  value={renewDraft.terms}
                  onChange={(e) => setRenewDraft((d) => ({ ...d, terms: e.target.value }))}
                  required
                />
              </Field>
            </div>
          </div>
          <div className={styles.actionRowEnd}>
            <Button tone="secondary" data-overlay-dismiss onClick={() => setRenewTarget(null)} disabled={busy}>
              Hủy
            </Button>
            <Button type="submit" busy={busy}>
              Tạo phiên bản gia hạn
            </Button>
          </div>
        </form>
      </Modal>
      )}
    </div>
  )
}
