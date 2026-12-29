import { useEffect, useState, type FormEvent } from 'react'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  Field,
  ListFooter,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  createInspectionChecklistTemplate,
  createRegulation,
  listInspectionChecklistTemplates,
  listRegulations,
  type CruiseRegulationView,
  type InspectionChecklistTemplateItem,
  type InspectionChecklistTemplateView,
} from './planning-api'
import styles from './PlanningWorkspace.module.css'

type GovernanceTab = 'regulations' | 'checklists'

export function OpsGovernancePage() {
  const [tab, setTab] = useState<GovernanceTab>('regulations')
  const [regPage, setRegPage] = useState(0)
  const [tplPage, setTplPage] = useState(0)
  const GOV_PAGE_SIZE = 10
  const [reloadTick, setReloadTick] = useState(0)

  const [regulations, setRegulations] = useState<readonly CruiseRegulationView[]>([])
  const [regSettledTick, setRegSettledTick] = useState(-1)
  const [regError, setRegError] = useState<string | null>(null)

  const [templates, setTemplates] = useState<readonly InspectionChecklistTemplateView[]>([])
  const [tplSettledTick, setTplSettledTick] = useState(-1)
  const [tplError, setTplError] = useState<string | null>(null)

  const regLoading = regSettledTick !== reloadTick
  const tplLoading = tplSettledTick !== reloadTick

  const [feedback, setFeedback] = useState<string | null>(null)
  const [modal, setModal] = useState<'regulation' | 'checklist' | null>(null)
  const [busy, setBusy] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  // Regulation form
  const [regCode, setRegCode] = useState('')
  const [regScope, setRegScope] = useState<'COMMON' | 'SPECIFIC'>('COMMON')
  const [regTitle, setRegTitle] = useState('')
  const [regBody, setRegBody] = useState('')

  // Checklist template form
  const [chkCode, setChkCode] = useState('')
  const [chkName, setChkName] = useState('')
  const [chkPolicy, setChkPolicy] = useState<'CALENDAR_DAYS_3_VN' | 'HOURS_72'>('CALENDAR_DAYS_3_VN')
  const [chkPolicyConfirmed, setChkPolicyConfirmed] = useState(true)
  const [chkSourceRef, setChkSourceRef] = useState('')
  const [chkItems, setChkItems] = useState<readonly InspectionChecklistTemplateItem[]>([
    { itemCode: 'SAFETY_VEST', label: 'Kiểm tra đầy đủ áo phao và thiết bị cứu sinh', mandatory: true, seq: 1 },
  ])

  useEffect(() => {
    const controller = new AbortController()
    listRegulations({ signal: controller.signal })
      .then(list => {
        if (!controller.signal.aborted) {
          setRegulations(list)
          setRegError(null)
          setRegSettledTick(reloadTick)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setRegError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh mục quy định chuyến.')
        setRegSettledTick(reloadTick)
      })
    listInspectionChecklistTemplates({ signal: controller.signal })
      .then(list => {
        if (!controller.signal.aborted) {
          setTemplates(list)
          setTplError(null)
          setTplSettledTick(reloadTick)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setTplError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh mục mẫu kiểm tra tàu T-3.')
        setTplSettledTick(reloadTick)
      })
    return () => controller.abort()
  }, [reloadTick])

  async function handleCreateRegulation(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!regCode.trim() || !regTitle.trim() || !regBody.trim()) {
      setModalError('Vui lòng nhập đầy đủ mã quy định, tiêu đề và nội dung.')
      return
    }
    setBusy(true)
    setModalError(null)
    try {
      const created = await createRegulation({
        code: regCode,
        scopeKind: regScope,
        title: regTitle,
        body: regBody,
      })
      setFeedback(`Đã tạo quy định "${created.title}" (${created.code} · v${created.version}).`)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo quy định mới.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateChecklist(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!chkCode.trim() || !chkName.trim()) {
      setModalError('Vui lòng nhập mã mẫu và tên mẫu kiểm tra tàu T-3.')
      return
    }
    const validItems = chkItems.filter(it => it.itemCode.trim() && it.label.trim())
    if (validItems.length === 0) {
      setModalError('Mẫu kiểm tra cần tối thiểu 1 hạng mục có đầy đủ mã và tên.')
      return
    }
    setBusy(true)
    setModalError(null)
    try {
      const created = await createInspectionChecklistTemplate({
        code: chkCode,
        name: chkName,
        t3Policy: chkPolicy,
        t3PolicyConfirmed: chkPolicyConfirmed,
        sourceReference: chkSourceRef.trim() || null,
        items: validItems.map((it, idx) => ({ ...it, seq: idx + 1 })),
      })
      setFeedback(`Đã tạo mẫu kiểm tra T-3 "${created.name}" (${created.code} · v${created.version}).`)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo mẫu kiểm tra tàu T-3.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Quy định chuyến & mẫu kiểm tra tàu T-3"
        description="Quản trị danh mục quy định hành khách áp dụng cho khung chuyến và mẫu kiểm tra kỹ thuật tàu trước khởi hành T-3."
        actions={
          tab === 'regulations' ? (
            <Button
              type="button"
              tone="primary"
              autoWidth
              onClick={() => {
                setRegCode('')
                setRegScope('COMMON')
                setRegTitle('')
                setRegBody('')
                setModalError(null)
                setModal('regulation')
              }}
            >
              Thêm quy định
            </Button>
          ) : (
            <Button
              type="button"
              tone="primary"
              autoWidth
              onClick={() => {
                setChkCode('')
                setChkName('')
                setChkPolicy('CALENDAR_DAYS_3_VN')
                setChkPolicyConfirmed(true)
                setChkSourceRef('')
                setChkItems([{ itemCode: 'SAFETY_VEST', label: 'Kiểm tra đầy đủ áo phao và thiết bị cứu sinh', mandatory: true, seq: 1 }])
                setModalError(null)
                setModal('checklist')
              }}
            >
              Tạo mẫu kiểm tra T-3
            </Button>
          )
        }
      />

      {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}

      <div className={styles.actionRow} role="tablist" aria-label="Nhóm danh mục quản trị vận hành">
        <Button type="button" tone={tab === 'regulations' ? 'primary' : 'secondary'} size="compact" autoWidth onClick={() => setTab('regulations')}>
          Quy định chuyến ({regulations.length})
        </Button>
        <Button type="button" tone={tab === 'checklists' ? 'primary' : 'secondary'} size="compact" autoWidth onClick={() => setTab('checklists')}>
          Mẫu kiểm tra tàu T-3 ({templates.length})
        </Button>
      </div>

      {tab === 'regulations' && (
        <Panel title={`Danh mục quy định chuyến (${regulations.length})`}>
          {regError && (
            <Notice tone="error" title="Không thể tải quy định">
              <div>{regError}</div>
              <div style={{ marginTop: 8 }}>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>Thử lại</Button>
              </div>
            </Notice>
          )}
          {regLoading ? (
            <Loading label="Đang tải danh mục quy định…" />
          ) : regError && regulations.length === 0 ? null : regulations.length === 0 ? (
            <Empty title="Chưa có quy định nào được ban hành" />
          ) : (() => {
            const totalPages = Math.max(1, Math.ceil(regulations.length / GOV_PAGE_SIZE))
            const safePage = Math.min(regPage, totalPages - 1)
            const start = safePage * GOV_PAGE_SIZE
            const pagedRegs = regulations.slice(start, start + GOV_PAGE_SIZE)
            return (
              <>
                <DataTable label="Danh mục quy định chuyến" headers={['Mã & phiên bản', 'Phạm vi', 'Tiêu đề', 'Nội dung tóm tắt']}>
                  {pagedRegs.map(r => (
                    <tr key={r.regulationId}>
                      <td className={styles.nowrap}><strong>{r.code}</strong> · Phiên bản {r.version}</td>
                      <td className={styles.nowrap}>
                        <Badge label={r.scopeKind === 'COMMON' ? 'Áp dụng chung' : 'Áp dụng riêng'} tone={r.scopeKind === 'COMMON' ? 'success' : 'neutral'} />
                      </td>
                      <td><strong>{r.title}</strong></td>
                      <td style={{ whiteSpace: 'pre-wrap' }}>{r.body}</td>
                    </tr>
                  ))}
                </DataTable>
                {regulations.length > GOV_PAGE_SIZE && (
                  <ListFooter summary={`Hiển thị ${start + 1}–${Math.min(start + GOV_PAGE_SIZE, regulations.length)} / ${regulations.length} quy định (Trang ${safePage + 1}/${totalPages})`}>
                    <Button type="button" tone="secondary" size="compact" autoWidth disabled={safePage <= 0} onClick={() => setRegPage(safePage - 1)}>Trang trước</Button>
                    <Button type="button" tone="secondary" size="compact" autoWidth disabled={safePage + 1 >= totalPages} onClick={() => setRegPage(safePage + 1)}>Trang sau</Button>
                  </ListFooter>
                )}
              </>
            )
          })()}
        </Panel>
      )}

      {tab === 'checklists' && (
        <Panel title={`Danh mục mẫu kiểm tra tàu T-3 (${templates.length})`}>
          {tplError && (
            <Notice tone="error" title="Không thể tải mẫu kiểm tra T-3">
              <div>{tplError}</div>
              <div style={{ marginTop: 8 }}>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>Thử lại</Button>
              </div>
            </Notice>
          )}
          {tplLoading ? (
            <Loading label="Đang tải mẫu kiểm tra T-3…" />
          ) : tplError && templates.length === 0 ? null : templates.length === 0 ? (
            <Empty title="Chưa có mẫu kiểm tra T-3 nào được thiết lập" />
          ) : (() => {
            const totalPages = Math.max(1, Math.ceil(templates.length / GOV_PAGE_SIZE))
            const safePage = Math.min(tplPage, totalPages - 1)
            const start = safePage * GOV_PAGE_SIZE
            const pagedTemplates = templates.slice(start, start + GOV_PAGE_SIZE)
            return (
              <>
                <DataTable label="Mẫu kiểm tra tàu T-3" headers={['Mã & phiên bản', 'Tên mẫu', 'Quy tắc T-3', 'Số hạng mục', 'Trạng thái']}>
                  {pagedTemplates.map(t => (
                    <tr key={t.id}>
                      <td className={styles.nowrap}><strong>{t.code}</strong> · Phiên bản {t.version}</td>
                      <td>
                        <strong>{t.name}</strong>
                        {t.sourceReference && <div className={styles.metaText}>Tham chiếu: {t.sourceReference}</div>}
                      </td>
                      <td className={styles.nowrap}>
                        {t.t3Policy === 'HOURS_72' ? 'Trước 72 giờ khởi hành' : 'Trước 3 ngày theo lịch Việt Nam'}
                      </td>
                      <td className={styles.numericCell}>{t.items.length} hạng mục</td>
                      <td className={styles.nowrap}>
                        <Badge label={t.status === 'ACTIVE' ? 'Đang áp dụng' : 'Ngừng áp dụng'} tone={t.status === 'ACTIVE' ? 'success' : 'neutral'} />
                      </td>
                    </tr>
                  ))}
                </DataTable>
                {templates.length > GOV_PAGE_SIZE && (
                  <ListFooter summary={`Hiển thị ${start + 1}–${Math.min(start + GOV_PAGE_SIZE, templates.length)} / ${templates.length} mẫu kiểm tra (Trang ${safePage + 1}/${totalPages})`}>
                    <Button type="button" tone="secondary" size="compact" autoWidth disabled={safePage <= 0} onClick={() => setTplPage(safePage - 1)}>Trang trước</Button>
                    <Button type="button" tone="secondary" size="compact" autoWidth disabled={safePage + 1 >= totalPages} onClick={() => setTplPage(safePage + 1)}>Trang sau</Button>
                  </ListFooter>
                )}
              </>
            )
          })()}
        </Panel>
      )}

      {modal === 'regulation' && (
        <Modal
          title="Thêm quy định chuyến du thuyền"
          onClose={() => { if (!busy) setModal(null) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setModal(null)}>Hủy</Button>
              <Button type="submit" form="cc-gov-reg-form" tone="primary" autoWidth busy={busy}>Lưu quy định</Button>
            </div>
          }
        >
          <form id="cc-gov-reg-form" className={styles.formStack} onSubmit={handleCreateRegulation} noValidate>
            {modalError && <Notice tone="error" title="Không thể lưu quy định">{modalError}</Notice>}
            <div className={styles.formGrid}>
              <Field htmlFor="gov-reg-code" label="Mã quy định *">
                <input id="gov-reg-code" type="text" maxLength={64} placeholder="VD: REG-SAFETY-01" value={regCode} onChange={e => setRegCode(e.target.value.toUpperCase())} disabled={busy} />
              </Field>
              <Field htmlFor="gov-reg-scope" label="Phạm vi áp dụng *">
                <select id="gov-reg-scope" value={regScope} onChange={e => setRegScope(e.target.value as 'COMMON' | 'SPECIFIC')} disabled={busy}>
                  <option value="COMMON">Áp dụng chung toàn đội tàu</option>
                  <option value="SPECIFIC">Áp dụng riêng cho khung chuyến</option>
                </select>
              </Field>
            </div>
            <Field htmlFor="gov-reg-title" label="Tiêu đề quy định *">
              <input id="gov-reg-title" type="text" maxLength={200} value={regTitle} onChange={e => setRegTitle(e.target.value)} disabled={busy} />
            </Field>
            <Field htmlFor="gov-reg-body" label="Nội dung quy định *">
              <textarea id="gov-reg-body" rows={5} value={regBody} onChange={e => setRegBody(e.target.value)} disabled={busy} />
            </Field>
          </form>
        </Modal>
      )}

      {modal === 'checklist' && (
        <Modal
          title="Tạo mẫu kiểm tra tàu trước khởi hành T-3"
          wide
          onClose={() => { if (!busy) setModal(null) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setModal(null)}>Hủy</Button>
              <Button type="submit" form="cc-gov-chk-form" tone="primary" autoWidth busy={busy}>Lưu mẫu kiểm tra</Button>
            </div>
          }
        >
          <form id="cc-gov-chk-form" className={styles.formStack} onSubmit={handleCreateChecklist} noValidate>
            {modalError && <Notice tone="error" title="Không thể lưu mẫu kiểm tra">{modalError}</Notice>}
            <div className={styles.formGrid}>
              <Field htmlFor="gov-chk-code" label="Mã mẫu *">
                <input id="gov-chk-code" type="text" maxLength={64} placeholder="VD: T3-STD-VN" value={chkCode} onChange={e => setChkCode(e.target.value.toUpperCase())} disabled={busy} />
              </Field>
              <Field htmlFor="gov-chk-name" label="Tên mẫu kiểm tra *">
                <input id="gov-chk-name" type="text" maxLength={200} value={chkName} onChange={e => setChkName(e.target.value)} disabled={busy} />
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="gov-chk-policy" label="Quy tắc tính hạn T-3 *">
                <select id="gov-chk-policy" value={chkPolicy} onChange={e => setChkPolicy(e.target.value as 'CALENDAR_DAYS_3_VN' | 'HOURS_72')} disabled={busy}>
                  <option value="CALENDAR_DAYS_3_VN">Trước 3 ngày theo lịch Việt Nam</option>
                  <option value="HOURS_72">Trước 72 giờ khởi hành</option>
                </select>
              </Field>
              <Field htmlFor="gov-chk-ref" label="Văn bản / quy chuẩn tham chiếu">
                <input id="gov-chk-ref" type="text" maxLength={300} value={chkSourceRef} onChange={e => setChkSourceRef(e.target.value)} disabled={busy} />
              </Field>
            </div>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={chkPolicyConfirmed} onChange={e => setChkPolicyConfirmed(e.target.checked)} disabled={busy} />
              <span>Đã xác nhận ban hành quy tắc T-3 áp dụng chính thức</span>
            </label>

            <div className={styles.stack} style={{ gap: 8 }}>
              <div className={styles.cardHeaderRow}>
                <strong>Danh sách hạng mục kiểm tra ({chkItems.length})</strong>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={busy}
                  onClick={() => setChkItems(prev => [...prev, { itemCode: '', label: '', mandatory: true, seq: prev.length + 1 }])}
                >
                  Thêm hạng mục
                </Button>
              </div>
              {chkItems.map((it, idx) => (
                <div key={idx} className={styles.actionRow} style={{ alignItems: 'flex-end' }}>
                  <Field htmlFor={`chk-code-${idx}`} label="Mã mục">
                    <input
                      id={`chk-code-${idx}`}
                      type="text"
                      value={it.itemCode}
                      disabled={busy}
                      onChange={e => setChkItems(prev => prev.map((r, i) => (i === idx ? { ...r, itemCode: e.target.value.toUpperCase() } : r)))}
                    />
                  </Field>
                  <Field htmlFor={`chk-label-${idx}`} label="Nội dung kiểm tra">
                    <input
                      id={`chk-label-${idx}`}
                      type="text"
                      value={it.label}
                      disabled={busy}
                      onChange={e => setChkItems(prev => prev.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r)))}
                    />
                  </Field>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 36 }}>
                    <input
                      type="checkbox"
                      checked={it.mandatory}
                      disabled={busy}
                      onChange={e => setChkItems(prev => prev.map((r, i) => (i === idx ? { ...r, mandatory: e.target.checked } : r)))}
                    />
                    <span>Bắt buộc</span>
                  </label>
                  {chkItems.length > 1 && (
                    <Button type="button" tone="danger" size="compact" autoWidth disabled={busy} onClick={() => setChkItems(prev => prev.filter((_, i) => i !== idx))}>
                      Xóa
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
