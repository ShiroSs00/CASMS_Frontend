import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ActionOverflowMenu, useUnsavedFormGuard, Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel, type OverflowMenuItem } from '@/shared/ui'
import controls from '@/shared/ui/Controls.module.css'
import { supplierV3Api } from '../api/supplier-v3-api'
import {
  canRenewContract,
  contractStatusTone,
  ENGAGEMENT_LABELS,
  formatContractStatus,
  formatEngagement,
  formatIsoDate,
  formatMoney,
  formatSupplierV3Error,
  groupContractsByCode,
  nextDayIso,
  OFFERING_SOURCE_LABELS,
  offeringSourceKind,
  shortOfferingUnitLabel,
  todayVietnamIso,
  type SupplierClassificationDto,
  type SupplierContractDto,
  type SupplierEngagement,
  type SupplierOfferingDto,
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
  const [editTarget, setEditTarget] = useState<SupplierContractDto | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<SupplierContractDto | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [detailTarget, setDetailTarget] = useState<SupplierContractDto | null>(null)
  const [detailOfferings, setDetailOfferings] = useState<{ contractId: string; items: SupplierOfferingDto[]; error: string | null }>({
    contractId: '',
    items: [],
    error: null,
  })
  const [activateTarget, setActivateTarget] = useState<SupplierContractDto | null>(null)
  const [renewTarget, setRenewTarget] = useState<SupplierContractDto | null>(null)

  useEffect(() => {
    if (!detailTarget) return
    const contractId = detailTarget.contractId
    const controller = new AbortController()
    void supplierV3Api
      .listOfferings(supplierId, contractId, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) {
          setDetailOfferings({ contractId, items, error: null })
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setDetailOfferings({
            contractId,
            items: [],
            error: formatSupplierV3Error(err, 'Không tải được danh mục cung ứng của hợp đồng.'),
          })
        }
      })
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailTarget(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      controller.abort()
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [detailTarget, supplierId])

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
  const [unknownOutcome, setUnknownOutcome] = useState(false)
  const inFlight = useRef(false)

  const grouped = groupContractsByCode(contracts)
  const supplierReadyForActivation =
    classification.status === 'ACTIVE' && classification.verificationStatus === 'VERIFIED'

  const openCreateModal = () => {
    setEditTarget(null)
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

  const openEditModal = (contract: SupplierContractDto) => {
    setModalError(null)
    setEditTarget(contract)
    setCreateDraft({ code: contract.code, engagementType: contract.engagementType ?? 'LONG_TERM', validFrom: contract.validFrom, validTo: contract.validTo, terms: contract.terms })
    setCreateOpen(true)
  }
  const handleDelete = async () => {
    if (!canUpdate || !deleteTarget || inFlight.current || unknownOutcome) return
    inFlight.current = true; setBusy(true); setModalError(null)
    try {
      await supplierV3Api.deleteContract(supplierId, deleteTarget.contractId)
      if (detailTarget?.contractId === deleteTarget.contractId) setDetailTarget(null)
      setDeleteTarget(null)
      await onReload()
    } catch (error: unknown) { if (mutationOutcomeUnknown(error)) setUnknownOutcome(true); setModalError(formatSupplierV3Error(error, 'Không thể xóa hợp đồng.')) }
    finally { inFlight.current = false; setBusy(false) }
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
    if (!canUpdate || inFlight.current || unknownOutcome) return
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
      const body = { code: createDraft.code.trim(), engagementType: createDraft.engagementType, validFrom: createDraft.validFrom, validTo: createDraft.validTo, terms: createDraft.terms.trim() }
      const created = editTarget
        ? await supplierV3Api.updateContract(supplierId, editTarget.contractId, body)
        : await supplierV3Api.createContract(supplierId, body)
      await onReload()
      setCreateOpen(false)
      setPanelSuccess(
        `Đã ${editTarget ? 'cập nhật' : 'tạo'} hợp đồng nháp ${created.code} (phiên bản v${created.version}). Tiếp tục bổ sung offering trước khi kích hoạt.`,
      )
    } catch (err: unknown) {
      if (mutationOutcomeUnknown(err)) setUnknownOutcome(true)
      setModalError(formatSupplierV3Error(err, 'Không thể tạo hợp đồng bản nháp.'))
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  const handleActivate = async (event: FormEvent) => {
    event.preventDefault()
    if (!canUpdate || !activateTarget || inFlight.current || unknownOutcome) return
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
      if (mutationOutcomeUnknown(err)) setUnknownOutcome(true)
      setModalError(formatSupplierV3Error(err, 'Không thể kích hoạt hợp đồng.'))
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  const handleRenew = async (event: FormEvent) => {
    event.preventDefault()
    if (!canUpdate || !renewTarget || inFlight.current || unknownOutcome) return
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
      if (mutationOutcomeUnknown(err)) setUnknownOutcome(true)
      setModalError(formatSupplierV3Error(err, 'Không thể tạo phiên bản gia hạn hợp đồng.'))
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  const guard = useUnsavedFormGuard(Boolean(createOpen && (createDraft.code || createDraft.terms) || activateTarget && activateDraft.documentRef || renewTarget), busy)
  return (
    <div className={styles.tabPanel}>
      {guard.prompt}
      {unknownOutcome && <Notice tone="warning" title="Chưa xác định kết quả lưu">Yêu cầu có thể đã được máy chủ xử lý. Không gửi lại thao tác này. Tải lại dữ liệu và đối chiếu trước khi tiếp tục.</Notice>}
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
          <div className={styles.tableScroll}>
            <DataTable
              label="Danh sách hợp đồng cung ứng"
              headers={['Mã hợp đồng', 'Phiên bản', 'Hình thức', 'Thời hạn hiệu lực', 'Trạng thái', 'Thao tác']}
            >
              {grouped.flatMap((group) =>
                group.versions.map((contract) => {
                  const isDraft = contract.status === 'DRAFT'
                  const isLatest = contract.version === group.latestVersion
                  const renewable = canRenewContract(contract, contracts)
                  return (
                    <tr key={contract.contractId}>
                      <td>
                        <div className={styles.identityStack}>
                          <button
                            type="button"
                            className={styles.identityPrimary}
                            style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', cursor: 'pointer' }}
                            onClick={() => setDetailTarget(contract)}
                          >
                            {contract.code}
                          </button>
                          {contract.documentRef && (
                            <span className={styles.identitySecondary}>Chứng từ: {contract.documentRef}</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className={styles.statusStack}>
                          <strong className={styles.mono}>v{contract.version}</strong>
                          {isLatest && <Badge label="Mới nhất" tone="info" />}
                        </div>
                      </td>
                      <td>
                        <Badge
                          label={formatEngagement(contract.engagementType)}
                          tone={contract.engagementType ? 'neutral' : 'warning'}
                        />
                      </td>
                      <td>
                        <div className={styles.identityStack}>
                          <span>
                            {formatIsoDate(contract.validFrom)} – {formatIsoDate(contract.validTo)}
                          </span>
                          {contract.signedOn && (
                            <span className={styles.identitySecondary}>Ngày ký: {formatIsoDate(contract.signedOn)}</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <Badge
                          label={formatContractStatus(contract.status)}
                          tone={contractStatusTone(contract.status)}
                        />
                      </td>
                      <td>
                        <ActionOverflowMenu
                          label={`Thao tác hợp đồng ${contract.code} v${contract.version}`}
                          items={[
                            {
                              id: 'detail',
                              label: 'Xem chi tiết hợp đồng',
                              onSelect: () => setDetailTarget(contract),
                            },
                            {
                              id: 'catalogue',
                              label: 'Xem danh mục cung ứng',
                              onSelect: () => onOpenOfferings(contract.contractId),
                            },
                            ...(canUpdate && isDraft ? [{ id: 'edit', label: 'Chỉnh sửa bản nháp', onSelect: () => openEditModal(contract) }] : []),
                            ...(canUpdate && isDraft ? [{
                              id: 'activate',
                              label: 'Kích hoạt hợp đồng',
                              disabled: !supplierReadyForActivation,
                              onSelect: () => openActivateModal(contract),
                            }] : []),
                            ...(canUpdate && renewable ? [{
                              id: 'renew',
                              label: 'Gia hạn phiên bản mới',
                              onSelect: () => openRenewModal(contract),
                            }] : []),
                            ...(canUpdate && isDraft ? [{ id: 'delete', label: 'Xóa hợp đồng nháp', danger: true, onSelect: () => { setModalError(null); setDeleteTarget(contract) } }] : []),
                          ] as OverflowMenuItem[]}
                        />
                      </td>
                    </tr>
                  )
                }),
              )}
            </DataTable>
          </div>
        )}

        {detailTarget && (() => {
          const siblingVersions = contracts
            .filter((c) => c.code === detailTarget.code)
            .sort((a, b) => b.version - a.version)
          const renewable = canRenewContract(detailTarget, contracts)
          const offeringsLoaded = detailOfferings.contractId === detailTarget.contractId
          return (
            <div
              className={styles.drawerBackdrop}
              role="presentation"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setDetailTarget(null)
              }}
            >
              <div
                className={styles.drawerPanel}
                role="dialog"
                aria-modal="true"
                aria-label={`Chi tiết hợp đồng ${detailTarget.code} phiên bản v${detailTarget.version}`}
              >
                <div className={styles.drawerHeader}>
                  <div className={styles.drawerTitleGroup}>
                    <h2 className={styles.drawerTitle}>
                      {detailTarget.code} · Phiên bản v{detailTarget.version}
                    </h2>
                    <div className={styles.metaStrip}>
                      <Badge
                        label={formatContractStatus(detailTarget.status)}
                        tone={contractStatusTone(detailTarget.status)}
                      />
                      <Badge
                        label={formatEngagement(detailTarget.engagementType)}
                        tone={detailTarget.engagementType ? 'info' : 'warning'}
                      />
                    </div>
                  </div>
                  <Button tone="text" size="compact" autoWidth onClick={() => setDetailTarget(null)} aria-label="Đóng chi tiết hợp đồng">
                    Đóng
                  </Button>
                </div>

                <div className={styles.drawerBody}>
                  <section className={styles.drawerSection}>
                    <h3 className={styles.drawerSectionTitle}>Thông tin hợp đồng</h3>
                    <dl className={styles.defList}>
                      <div className={styles.defItem}>
                        <dt>Mã hợp đồng</dt>
                        <dd className={styles.mono}>{detailTarget.code}</dd>
                      </div>
                      <div className={styles.defItem}>
                        <dt>Phiên bản</dt>
                        <dd>v{detailTarget.version}</dd>
                      </div>
                      <div className={styles.defItem}>
                        <dt>Thời hạn hiệu lực</dt>
                        <dd>{formatIsoDate(detailTarget.validFrom)} – {formatIsoDate(detailTarget.validTo)}</dd>
                      </div>
                      <div className={styles.defItem}>
                        <dt>Ngày ký thực tế</dt>
                        <dd>{detailTarget.signedOn ? formatIsoDate(detailTarget.signedOn) : 'Chưa ký'}</dd>
                      </div>
                      <div className={`${styles.defItem} ${styles.fullSpan}`}>
                        <dt>Tham chiếu chứng từ</dt>
                        <dd className={styles.mono}>{detailTarget.documentRef || 'Chưa cập nhật'}</dd>
                      </div>
                    </dl>
                  </section>

                  <section className={styles.drawerSection}>
                    <h3 className={styles.drawerSectionTitle}>Điều khoản hợp đồng</h3>
                    <div className={styles.termsReadingSurface} tabIndex={0} aria-label="Nội dung điều khoản hợp đồng">
                      {detailTarget.terms || 'Chưa ghi nhận điều khoản chi tiết.'}
                    </div>
                  </section>

                  <section className={styles.drawerSection}>
                    <h3 className={styles.drawerSectionTitle}>
                      Lịch sử phiên bản ({siblingVersions.length})
                    </h3>
                    <div className={styles.versionList}>
                      {siblingVersions.map((ver) => {
                        const isCurrent = ver.contractId === detailTarget.contractId
                        return (
                          <button
                            key={ver.contractId}
                            type="button"
                            className={`${styles.versionRow} ${isCurrent ? styles.versionRowActive : ''}`}
                            onClick={() => setDetailTarget(ver)}
                          >
                            <span>
                              <strong className={styles.mono}>v{ver.version}</strong>
                              {' · '}
                              {formatIsoDate(ver.validFrom)} – {formatIsoDate(ver.validTo)}
                            </span>
                            <Badge
                              label={formatContractStatus(ver.status)}
                              tone={contractStatusTone(ver.status)}
                            />
                          </button>
                        )
                      })}
                    </div>
                  </section>

                  <section className={styles.drawerSection}>
                    <h3 className={styles.drawerSectionTitle}>
                      Mục cung ứng thuộc hợp đồng {offeringsLoaded ? `(${detailOfferings.items.length})` : ''}
                    </h3>
                    {!offeringsLoaded ? (
                      <Loading label="Đang tải mục cung ứng…" />
                    ) : detailOfferings.error ? (
                      <Notice tone="warning" title="Chưa tải được mục cung ứng">{detailOfferings.error}</Notice>
                    ) : detailOfferings.items.length === 0 ? (
                      <p className={styles.subtext}>Phiên bản hợp đồng này chưa có mục cung ứng nào.</p>
                    ) : (
                      <DataTable
                        label="Mục cung ứng trong hợp đồng"
                        headers={['Mã cung ứng', 'Loại', 'Đơn vị', 'Đơn giá', 'Hạn mức']}
                        numericColumns={[3, 4]}
                      >
                        {detailOfferings.items.map((item) => (
                          <tr key={item.offeringId}>
                            <td className={styles.mono}>{item.code}</td>
                            <td>{OFFERING_SOURCE_LABELS[offeringSourceKind(item)]}</td>
                            <td>{shortOfferingUnitLabel(item.unit)}</td>
                            <td className={styles.numeric}>{formatMoney(item.unitCost, item.currency)}</td>
                            <td className={styles.numeric}>{item.maxQuantity ?? 'Không giới hạn'}</td>
                          </tr>
                        ))}
                      </DataTable>
                    )}
                  </section>

                  {detailTarget.status === 'DRAFT' && (
                    <p className={styles.subtext}>
                      Lưu ý: Hợp đồng bản nháp hiện chỉ hỗ trợ xem chi tiết, bổ sung mục cung ứng và kích hoạt (API cập nhật nội dung bản nháp chưa được Backend cung cấp).
                    </p>
                  )}
                </div>

                <div className={styles.drawerFooter}>
                  <Button tone="secondary" size="compact" autoWidth onClick={() => setDetailTarget(null)}>
                    Đóng
                  </Button>
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => {
                      const id = detailTarget.contractId
                      setDetailTarget(null)
                      onOpenOfferings(id)
                    }}
                  >
                    Mở danh mục cung ứng
                  </Button>
                  {canUpdate && renewable && (
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        const target = detailTarget
                        setDetailTarget(null)
                        openRenewModal(target)
                      }}
                    >
                      Gia hạn phiên bản mới
                    </Button>
                  )}
                  {canUpdate && detailTarget.status === 'DRAFT' && (
                    <Button
                      size="compact"
                      autoWidth
                      disabled={!supplierReadyForActivation}
                      onClick={() => {
                        const target = detailTarget
                        setDetailTarget(null)
                        openActivateModal(target)
                      }}
                    >
                      Kích hoạt hợp đồng
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )
        })()}
      </Panel>

      {deleteTarget && <Modal title={`Xóa hợp đồng ${deleteTarget.code}?`} busy={busy} onClose={() => setDeleteTarget(null)}>
        <p>Chỉ xóa bản nháp chưa có dữ liệu liên kết. Các mục cung ứng chưa sử dụng thuộc bản nháp cũng sẽ bị xóa.</p>
        {modalError && <Notice tone="error" title="Chưa thể xóa hợp đồng">{modalError}</Notice>}
        <div className={styles.actionRowEnd}><Button tone="secondary" onClick={() => setDeleteTarget(null)} disabled={busy}>Hủy</Button><Button tone="danger" busy={busy} onClick={() => void handleDelete()}>Xóa hợp đồng nháp</Button></div>
      </Modal>}
      {/* Modal: Tạo hợp đồng bản nháp */}
      {createOpen && (
      <Modal
        title={editTarget ? `Chỉnh sửa hợp đồng ${editTarget.code}` : "Tạo hợp đồng bản nháp"}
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
              {editTarget ? 'Lưu thay đổi' : 'Tạo bản nháp'}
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
