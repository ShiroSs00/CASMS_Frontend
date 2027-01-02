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
  Tabs,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { formatRegulationCodeVi } from '@/shared/lib/clean-core-labels'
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

type DraftChecklistItem = InspectionChecklistTemplateItem & {
  clientKey: string
}

let chkItemSeq = 0
function nextChkItemKey(): string {
  chkItemSeq += 1
  return `chk-item-${chkItemSeq}`
}

function formatT3PolicyLabel(policy: string): string {
  if (policy === 'HOURS_72') return 'Trước 72 giờ khởi hành'
  if (policy === 'CALENDAR_DAYS_3_VN') return 'Trước 3 ngày theo lịch Việt Nam'
  return 'Quy tắc kiểm tra T-3 đã cấu hình'
}

function suggestGovCode(prefix: string, title: string): string {
  const ascii = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28)
  return ascii ? `${prefix}-${ascii}` : `${prefix}-01`
}

export function OpsGovernancePage() {
  const [tab, setTab] = useState<GovernanceTab>('regulations')
  const [regQuery, setRegQuery] = useState('')
  const [regScopeFilter, setRegScopeFilter] = useState<'ALL' | 'COMMON' | 'SPECIFIC'>('ALL')
  const [regPage, setRegPage] = useState(0)
  const [tplQuery, setTplQuery] = useState('')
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
  const [inspectTemplate, setInspectTemplate] = useState<InspectionChecklistTemplateView | null>(null)
  const [busy, setBusy] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  // Regulation form
  const [regCode, setRegCode] = useState('')
  const [regScope, setRegScope] = useState<'COMMON' | 'SPECIFIC'>('COMMON')
  const [regTitle, setRegTitle] = useState('')
  const [regBody, setRegBody] = useState('')
  const [regFieldErrors, setRegFieldErrors] = useState<{ code?: string; title?: string; body?: string }>({})

  // Checklist template form
  const [chkCode, setChkCode] = useState('')
  const [chkName, setChkName] = useState('')
  const [chkPolicy, setChkPolicy] = useState<'CALENDAR_DAYS_3_VN' | 'HOURS_72'>('CALENDAR_DAYS_3_VN')
  const [chkPolicyConfirmed, setChkPolicyConfirmed] = useState(true)
  const [chkSourceRef, setChkSourceRef] = useState('')
  const [chkFieldErrors, setChkFieldErrors] = useState<{ code?: string; name?: string }>({})
  const [chkItems, setChkItems] = useState<readonly DraftChecklistItem[]>(() => [
    {
      clientKey: nextChkItemKey(),
      itemCode: 'SAFETY_VEST',
      label: 'Kiểm tra đầy đủ áo phao và thiết bị cứu sinh',
      mandatory: true,
      seq: 1,
    },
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
    const nextErrors: { code?: string; title?: string; body?: string } = {}
    const trimmedCode = regCode.trim()
    if (!trimmedCode || !/^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/.test(trimmedCode)) {
      nextErrors.code = 'Mã quy định gồm 2–64 ký tự chữ, số, gạch dưới hoặc gạch ngang.'
    }
    if (!regTitle.trim() || regTitle.trim().length > 200) {
      nextErrors.title = 'Tiêu đề quy định là bắt buộc (tối đa 200 ký tự).'
    }
    if (!regBody.trim() || regBody.trim().length > 5000) {
      nextErrors.body = 'Nội dung quy định là bắt buộc (tối đa 5.000 ký tự).'
    }
    if (nextErrors.code || nextErrors.title || nextErrors.body) {
      setRegFieldErrors(nextErrors)
      setModalError('Vui lòng kiểm tra lại các trường đánh dấu lỗi trước khi lưu.')
      return
    }
    setBusy(true)
    setRegFieldErrors({})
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
      if (err instanceof CleanCoreApiError && (err.status === 409 || err.field === 'code')) {
        const msg = err.status === 409
          ? 'Mã quy định này đã tồn tại trong danh mục. Vui lòng chọn mã khác.'
          : err.message
        setRegFieldErrors({ code: msg })
        setModalError(msg)
        window.requestAnimationFrame(() => document.getElementById('gov-reg-code')?.focus())
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo quy định mới.')
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateChecklist(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const nextErrors: { code?: string; name?: string } = {}
    const trimmedCode = chkCode.trim()
    if (!trimmedCode || !/^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/.test(trimmedCode)) {
      nextErrors.code = 'Mã mẫu gồm 2–64 ký tự chữ, số, gạch dưới hoặc gạch ngang.'
    }
    if (!chkName.trim() || chkName.trim().length > 200) {
      nextErrors.name = 'Tên mẫu kiểm tra là bắt buộc (tối đa 200 ký tự).'
    }
    if (nextErrors.code || nextErrors.name) {
      setChkFieldErrors(nextErrors)
      setModalError('Vui lòng kiểm tra lại các trường đánh dấu lỗi trước khi lưu.')
      return
    }
    setChkFieldErrors({})
    for (let i = 0; i < chkItems.length; i += 1) {
      const hasCode = Boolean(chkItems[i].itemCode.trim())
      const hasLabel = Boolean(chkItems[i].label.trim())
      if (hasCode !== hasLabel) {
        setModalError(`Hạng mục #${i + 1} đang điền dở (${hasCode ? 'thiếu tên hạng mục' : 'thiếu mã hạng mục'}). Vui lòng nhập đầy đủ hoặc xóa dòng này.`)
        return
      }
      if (hasCode && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(chkItems[i].itemCode.trim())) {
        setModalError(`Mã hạng mục #${i + 1} chỉ gồm chữ, số, gạch dưới hoặc gạch ngang (tối đa 64 ký tự).`)
        return
      }
    }
    const validItems = chkItems
      .filter(it => it.itemCode.trim() && it.label.trim())
      .map(({ itemCode, label, mandatory, seq }) => ({
        itemCode: itemCode.trim().toUpperCase(),
        label: label.trim(),
        mandatory,
        seq,
      }))
    if (validItems.length === 0) {
      setModalError('Mẫu kiểm tra cần tối thiểu 1 hạng mục có đầy đủ mã và tên.')
      return
    }
    const seenCodes = new Set<string>()
    for (const it of validItems) {
      if (seenCodes.has(it.itemCode)) {
        setModalError(`Mã hạng mục "${it.itemCode}" bị trùng lặp trong cùng mẫu kiểm tra. Vui lòng đặt mã khác nhau cho từng hạng mục.`)
        return
      }
      seenCodes.add(it.itemCode)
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
      if (err instanceof CleanCoreApiError && (err.status === 409 || err.field === 'code')) {
        const msg = err.status === 409
          ? 'Mã mẫu kiểm tra này đã tồn tại trong danh mục. Vui lòng chọn mã khác.'
          : err.message
        setChkFieldErrors({ code: msg })
        setModalError(msg)
        window.requestAnimationFrame(() => document.getElementById('gov-chk-code')?.focus())
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo mẫu kiểm tra tàu T-3.')
      }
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
                setRegFieldErrors({})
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
                setChkFieldErrors({})
                setChkItems([
                  {
                    clientKey: nextChkItemKey(),
                    itemCode: 'SAFETY_VEST',
                    label: 'Kiểm tra đầy đủ áo phao và thiết bị cứu sinh',
                    mandatory: true,
                    seq: 1,
                  },
                ])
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

      <Tabs<GovernanceTab>
        id="ops-governance"
        label="Nhóm danh mục quản trị vận hành"
        value={tab}
        onChange={setTab}
        items={[
          { key: 'regulations', label: `Quy định chuyến (${regulations.length})` },
          { key: 'checklists', label: `Mẫu kiểm tra tàu T-3 (${templates.length})` },
        ]}
      />

      {tab === 'regulations' && (
        <Panel title={`Danh mục quy định chuyến (${regulations.length})`}>
          <div className={styles.actionRow} style={{ marginBottom: 12, alignItems: 'flex-end' }}>
            <div style={{ flex: '1 1 240px' }}>
              <Field htmlFor="gov-reg-search" label="Tìm theo mã, tiêu đề hoặc nội dung">
                <input
                  id="gov-reg-search"
                  type="search"
                  placeholder="Nhập từ khóa quy định…"
                  value={regQuery}
                  onChange={e => {
                    setRegQuery(e.target.value)
                    setRegPage(0)
                  }}
                />
              </Field>
            </div>
            <Field htmlFor="gov-reg-scope-filter" label="Phạm vi">
              <select
                id="gov-reg-scope-filter"
                value={regScopeFilter}
                onChange={e => {
                  setRegScopeFilter(e.target.value as 'ALL' | 'COMMON' | 'SPECIFIC')
                  setRegPage(0)
                }}
              >
                <option value="ALL">Tất cả phạm vi</option>
                <option value="COMMON">Áp dụng chung</option>
                <option value="SPECIFIC">Áp dụng riêng</option>
              </select>
            </Field>
            {(regQuery.trim() || regScopeFilter !== 'ALL') && (
              <Button
                type="button"
                tone="text"
                size="compact"
                autoWidth
                onClick={() => {
                  setRegQuery('')
                  setRegScopeFilter('ALL')
                  setRegPage(0)
                }}
              >
                Đặt lại
              </Button>
            )}
          </div>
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
            const qNorm = regQuery.trim().toLocaleLowerCase('vi-VN')
            const filteredRegs = regulations.filter(r => {
              if (regScopeFilter !== 'ALL' && r.scopeKind !== regScopeFilter) return false
              if (!qNorm) return true
              return (
                r.code.toLocaleLowerCase('vi-VN').includes(qNorm)
                || r.title.toLocaleLowerCase('vi-VN').includes(qNorm)
                || r.body.toLocaleLowerCase('vi-VN').includes(qNorm)
              )
            })
            if (filteredRegs.length === 0) {
              return (
                <Empty title="Không tìm thấy quy định khớp bộ lọc hiện tại">
                  <div style={{ marginTop: 8 }}>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setRegQuery('')
                        setRegScopeFilter('ALL')
                        setRegPage(0)
                      }}
                    >
                      Đặt lại bộ lọc
                    </Button>
                  </div>
                </Empty>
              )
            }
            const totalPages = Math.max(1, Math.ceil(filteredRegs.length / GOV_PAGE_SIZE))
            const safePage = Math.min(regPage, totalPages - 1)
            const start = safePage * GOV_PAGE_SIZE
            const pagedRegs = filteredRegs.slice(start, start + GOV_PAGE_SIZE)
            return (
              <>
                <DataTable label="Danh mục quy định chuyến" headers={['Tiêu đề & nhóm', 'Phiên bản', 'Phạm vi', 'Nội dung tóm tắt']} compact>
                  {pagedRegs.map(r => {
                    const isLongBody = r.body.length > 180 || r.body.includes('\n')
                    const groupLabel = formatRegulationCodeVi(r.code)
                    return (
                    <tr key={r.regulationId}>
                      <td style={{ minWidth: 180 }}>
                        <strong>{r.title}</strong>
                        {groupLabel && <div className={styles.metaText}>{groupLabel}</div>}
                      </td>
                      <td className={styles.nowrap}>Phiên bản {r.version}</td>
                      <td className={styles.nowrap}>
                        <Badge label={r.scopeKind === 'COMMON' ? 'Áp dụng chung' : 'Áp dụng riêng'} tone={r.scopeKind === 'COMMON' ? 'success' : 'neutral'} />
                      </td>
                      <td>
                        {isLongBody ? (
                          <details>
                            <summary style={{ cursor: 'pointer' }}>
                              {r.body.replace(/\s+/g, ' ').slice(0, 140)}… <span className={styles.metaText}>(Xem đầy đủ)</span>
                            </summary>
                            <div style={{ whiteSpace: 'pre-wrap', marginTop: 6 }}>{r.body}</div>
                          </details>
                        ) : (
                          <span style={{ whiteSpace: 'pre-wrap' }}>{r.body}</span>
                        )}
                      </td>
                    </tr>
                    )
                  })}
                </DataTable>
                {filteredRegs.length > GOV_PAGE_SIZE && (
                  <ListFooter summary={`Hiển thị ${start + 1}–${Math.min(start + GOV_PAGE_SIZE, filteredRegs.length)} / ${filteredRegs.length} quy định (Trang ${safePage + 1}/${totalPages})`}>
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
          <div className={styles.actionRow} style={{ marginBottom: 12, alignItems: 'flex-end' }}>
            <div style={{ flex: '1 1 240px' }}>
              <Field htmlFor="gov-tpl-search" label="Tìm theo mã, tên mẫu hoặc hạng mục">
                <input
                  id="gov-tpl-search"
                  type="search"
                  placeholder="VD: T3-STD hoặc áo phao…"
                  value={tplQuery}
                  onChange={e => {
                    setTplQuery(e.target.value)
                    setTplPage(0)
                  }}
                />
              </Field>
            </div>
            {tplQuery.trim() && (
              <Button
                type="button"
                tone="text"
                size="compact"
                autoWidth
                onClick={() => {
                  setTplQuery('')
                  setTplPage(0)
                }}
              >
                Đặt lại
              </Button>
            )}
          </div>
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
            const qNorm = tplQuery.trim().toLocaleLowerCase('vi-VN')
            const filteredTemplates = !qNorm
              ? templates
              : templates.filter(t => (
                  t.code.toLocaleLowerCase('vi-VN').includes(qNorm)
                  || t.name.toLocaleLowerCase('vi-VN').includes(qNorm)
                  || (t.sourceReference ?? '').toLocaleLowerCase('vi-VN').includes(qNorm)
                  || t.items.some(it =>
                    it.itemCode.toLocaleLowerCase('vi-VN').includes(qNorm)
                    || it.label.toLocaleLowerCase('vi-VN').includes(qNorm),
                  )
                ))
            if (filteredTemplates.length === 0) {
              return (
                <Empty title="Không tìm thấy mẫu kiểm tra T-3 phù hợp">
                  <div style={{ marginTop: 8 }}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => { setTplQuery(''); setTplPage(0) }}>
                      Đặt lại bộ lọc
                    </Button>
                  </div>
                </Empty>
              )
            }
            const totalPages = Math.max(1, Math.ceil(filteredTemplates.length / GOV_PAGE_SIZE))
            const safePage = Math.min(tplPage, totalPages - 1)
            const start = safePage * GOV_PAGE_SIZE
            const pagedTemplates = filteredTemplates.slice(start, start + GOV_PAGE_SIZE)
            return (
              <>
                <DataTable
                  label="Mẫu kiểm tra tàu T-3"
                  headers={['Mã & phiên bản', 'Tên mẫu', 'Quy tắc T-3', 'Số hạng mục', 'Trạng thái', '']}
                  compact
                  stickyLastColumn
                >
                  {pagedTemplates.map(t => (
                    <tr key={t.id}>
                      <td className={styles.nowrap}><strong>{t.code}</strong> · Phiên bản {t.version}</td>
                      <td>
                        <strong>{t.name}</strong>
                        {t.sourceReference && <div className={styles.metaText}>Tham chiếu: {t.sourceReference}</div>}
                      </td>
                      <td className={styles.nowrap}>
                        {formatT3PolicyLabel(t.t3Policy)}
                      </td>
                      <td className={styles.numericCell}>{t.items.length} hạng mục</td>
                      <td className={styles.nowrap}>
                        <Badge label={t.status === 'ACTIVE' ? 'Đang áp dụng' : 'Ngừng áp dụng'} tone={t.status === 'ACTIVE' ? 'success' : 'neutral'} />
                      </td>
                      <td className={styles.nowrap}>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={() => setInspectTemplate(t)}
                        >
                          Xem hạng mục
                        </Button>
                      </td>
                    </tr>
                  ))}
                </DataTable>
                {filteredTemplates.length > GOV_PAGE_SIZE && (
                  <ListFooter summary={`Hiển thị ${start + 1}–${Math.min(start + GOV_PAGE_SIZE, filteredTemplates.length)} / ${filteredTemplates.length} mẫu kiểm tra (Trang ${safePage + 1}/${totalPages})`}>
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
          dirty={Boolean(regCode.trim() || regTitle.trim() || regBody.trim() || regScope !== 'COMMON')}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setModal(null)}>Hủy</Button>
              <Button type="submit" form="cc-gov-reg-form" tone="primary" autoWidth busy={busy}>Lưu quy định</Button>
            </div>
          }
        >
          <form id="cc-gov-reg-form" className={styles.formStack} onSubmit={handleCreateRegulation} noValidate>
            {modalError && <Notice tone="error" title="Không thể lưu quy định">{modalError}</Notice>}
            <div className={styles.formGrid}>
              <Field htmlFor="gov-reg-code" label="Mã quy định *" error={regFieldErrors.code}>
                <div className={styles.actionRow}>
                  <input
                    id="gov-reg-code"
                    type="text"
                    maxLength={64}
                    placeholder="VD: REG-SAFETY-01"
                    value={regCode}
                    onChange={e => {
                      setRegCode(e.target.value.toUpperCase())
                      if (regFieldErrors.code) setRegFieldErrors(prev => ({ ...prev, code: undefined }))
                    }}
                    disabled={busy}
                    style={{ flex: 1 }}
                  />
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={busy}
                    onClick={() => {
                      setRegCode(suggestGovCode('REG', regTitle))
                      if (regFieldErrors.code) setRegFieldErrors(prev => ({ ...prev, code: undefined }))
                    }}
                  >
                    Gợi ý mã
                  </Button>
                </div>
              </Field>
              <Field htmlFor="gov-reg-scope" label="Phạm vi áp dụng *">
                <select id="gov-reg-scope" value={regScope} onChange={e => setRegScope(e.target.value as 'COMMON' | 'SPECIFIC')} disabled={busy}>
                  <option value="COMMON">Áp dụng chung toàn đội tàu</option>
                  <option value="SPECIFIC">Áp dụng riêng cho khung chuyến</option>
                </select>
              </Field>
            </div>
            <Field htmlFor="gov-reg-title" label="Tiêu đề quy định *" hint={`${regTitle.length} / 200 ký tự`} error={regFieldErrors.title}>
              <input
                id="gov-reg-title"
                type="text"
                maxLength={200}
                value={regTitle}
                onChange={e => {
                  setRegTitle(e.target.value)
                  if (regFieldErrors.title) setRegFieldErrors(prev => ({ ...prev, title: undefined }))
                }}
                disabled={busy}
              />
            </Field>
            <Field htmlFor="gov-reg-body" label="Nội dung quy định *" hint={`${regBody.length} / 5.000 ký tự`} error={regFieldErrors.body}>
              <textarea
                id="gov-reg-body"
                rows={5}
                maxLength={5000}
                value={regBody}
                onChange={e => {
                  setRegBody(e.target.value)
                  if (regFieldErrors.body) setRegFieldErrors(prev => ({ ...prev, body: undefined }))
                }}
                disabled={busy}
              />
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
          dirty={Boolean(chkCode.trim() || chkName.trim() || chkSourceRef.trim() || chkItems.length > 1)}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setModal(null)}>Hủy</Button>
              <Button type="submit" form="cc-gov-chk-form" tone="primary" autoWidth busy={busy}>Lưu mẫu kiểm tra</Button>
            </div>
          }
        >
          <form id="cc-gov-chk-form" className={styles.formStack} onSubmit={handleCreateChecklist} noValidate>
            {modalError && <Notice tone="error" title="Không thể lưu mẫu kiểm tra">{modalError}</Notice>}
            <div className={styles.formGrid}>
              <Field htmlFor="gov-chk-code" label="Mã mẫu *" error={chkFieldErrors.code}>
                <div className={styles.actionRow}>
                  <input
                    id="gov-chk-code"
                    type="text"
                    maxLength={64}
                    placeholder="VD: T3-STD-VN"
                    value={chkCode}
                    onChange={e => {
                      setChkCode(e.target.value.toUpperCase())
                      if (chkFieldErrors.code) setChkFieldErrors(prev => ({ ...prev, code: undefined }))
                    }}
                    disabled={busy}
                    style={{ flex: 1 }}
                  />
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={busy}
                    onClick={() => {
                      setChkCode(suggestGovCode('T3', chkName))
                      if (chkFieldErrors.code) setChkFieldErrors(prev => ({ ...prev, code: undefined }))
                    }}
                  >
                    Gợi ý mã
                  </Button>
                </div>
              </Field>
              <Field htmlFor="gov-chk-name" label="Tên mẫu kiểm tra *" hint={`${chkName.length} / 200 ký tự`} error={chkFieldErrors.name}>
                <input
                  id="gov-chk-name"
                  type="text"
                  maxLength={200}
                  value={chkName}
                  onChange={e => {
                    setChkName(e.target.value)
                    if (chkFieldErrors.name) setChkFieldErrors(prev => ({ ...prev, name: undefined }))
                  }}
                  disabled={busy}
                />
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="gov-chk-policy" label="Quy tắc tính hạn T-3 *">
                <select id="gov-chk-policy" value={chkPolicy} onChange={e => setChkPolicy(e.target.value as 'CALENDAR_DAYS_3_VN' | 'HOURS_72')} disabled={busy}>
                  <option value="CALENDAR_DAYS_3_VN">Trước 3 ngày theo lịch Việt Nam</option>
                  <option value="HOURS_72">Trước 72 giờ khởi hành</option>
                </select>
              </Field>
              <Field htmlFor="gov-chk-ref" label="Văn bản / quy chuẩn tham chiếu" hint={`${chkSourceRef.length} / 300 ký tự`}>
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
                  onClick={() =>
                    setChkItems(prev => [
                      ...prev,
                      { clientKey: nextChkItemKey(), itemCode: '', label: '', mandatory: true, seq: prev.length + 1 },
                    ])
                  }
                >
                  Thêm hạng mục
                </Button>
              </div>
              {chkItems.map((it, idx) => (
                <div key={it.clientKey} className={styles.actionRow} style={{ alignItems: 'flex-end' }}>
                  <Field htmlFor={`chk-code-${idx}`} label="Mã mục">
                    <input
                      id={`chk-code-${idx}`}
                      type="text"
                      maxLength={64}
                      value={it.itemCode}
                      disabled={busy}
                      onChange={e => setChkItems(prev => prev.map(r => (r.clientKey === it.clientKey ? { ...r, itemCode: e.target.value.toUpperCase() } : r)))}
                    />
                  </Field>
                  <Field htmlFor={`chk-label-${idx}`} label="Nội dung kiểm tra">
                    <input
                      id={`chk-label-${idx}`}
                      type="text"
                      maxLength={200}
                      value={it.label}
                      disabled={busy}
                      onChange={e => setChkItems(prev => prev.map(r => (r.clientKey === it.clientKey ? { ...r, label: e.target.value } : r)))}
                    />
                  </Field>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 36 }}>
                    <input
                      type="checkbox"
                      checked={it.mandatory}
                      disabled={busy}
                      onChange={e => setChkItems(prev => prev.map(r => (r.clientKey === it.clientKey ? { ...r, mandatory: e.target.checked } : r)))}
                    />
                    <span>Bắt buộc</span>
                  </label>
                  {chkItems.length > 1 && (
                    <Button type="button" tone="danger" size="compact" autoWidth disabled={busy} onClick={() => setChkItems(prev => prev.filter(r => r.clientKey !== it.clientKey))}>
                      Xóa
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </form>
        </Modal>
      )}

      {inspectTemplate && (
        <Modal
          title={`Chi tiết mẫu kiểm tra T-3 — ${inspectTemplate.name}`}
          description={`${inspectTemplate.code} · Phiên bản ${inspectTemplate.version} · ${formatT3PolicyLabel(inspectTemplate.t3Policy)}`}
          wide
          protectChanges={false}
          onClose={() => setInspectTemplate(null)}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth onClick={() => setInspectTemplate(null)}>Đóng</Button>
            </div>
          }
        >
          <div className={styles.stack}>
            {inspectTemplate.sourceReference && (
              <div className={styles.metaText}>Văn bản / quy chuẩn tham chiếu: <strong>{inspectTemplate.sourceReference}</strong></div>
            )}
            {inspectTemplate.items.length === 0 ? (
              <Empty title="Mẫu kiểm tra này chưa có hạng mục nào" />
            ) : (
              <DataTable label="Hạng mục trong mẫu kiểm tra T-3" headers={['Thứ tự', 'Mã mục', 'Nội dung kiểm tra', 'Yêu cầu']} numericColumns={[0]} compact>
                {[...inspectTemplate.items]
                  .sort((a, b) => a.seq - b.seq)
                  .map(item => (
                    <tr key={`${item.seq}-${item.itemCode}`}>
                      <td className={styles.numericCell}>{item.seq}</td>
                      <td className={styles.nowrap}><strong>{item.itemCode}</strong></td>
                      <td>{item.label}</td>
                      <td className={styles.nowrap}>
                        <Badge label={item.mandatory ? 'Bắt buộc' : 'Khuyến nghị'} tone={item.mandatory ? 'warning' : 'neutral'} />
                      </td>
                    </tr>
                  ))}
              </DataTable>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
