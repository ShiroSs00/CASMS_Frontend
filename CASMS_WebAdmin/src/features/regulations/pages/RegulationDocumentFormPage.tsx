import { useCallback, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Button, Field, Loading, Notice, PageHeader, Panel, SafeMarkdown, useUnsavedFormGuard } from '@/shared/ui'
import { regulationDocumentApi } from '../api/regulation-document-api'
import {
  documentDate,
  documentRoot,
  documentScope,
  documentUrl,
  isoToVietnameseDate,
  parseVietnameseDateToIso,
  regulationDocumentErrorMessage,
  sameDocumentInput,
  unsafeDocumentText,
  type DocumentInput,
  type RegulationDocument,
} from '../model/regulation-document'
import styles from '../components/RegulationDocument.module.css'

const MAX_CONTENT_LENGTH = 100_000

function VietnameseDateField({
  id,
  name,
  valueIso,
  required = false,
  onChange,
}: {
  id: string
  name: string
  valueIso: string
  required?: boolean
  onChange: (nextIso: string, rawText: string) => void
}) {
  const [text, setText] = useState(() => isoToVietnameseDate(valueIso))

  function handleText(raw: string) {
    setText(raw)
    const parsed = parseVietnameseDateToIso(raw)
    onChange(parsed ?? '', raw)
  }

  function handlePicker(nextIso: string) {
    const formatted = isoToVietnameseDate(nextIso)
    setText(formatted)
    onChange(nextIso, formatted)
  }

  return (
    <div className={styles.dateFieldWrap}>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        placeholder="dd/mm/yyyy"
        maxLength={10}
        required={required}
        value={text}
        onChange={event => handleText(event.target.value)}
      />
      <input type="hidden" name={name} value={valueIso} />
      <span className={styles.datePickerTrigger} title="Chọn ngày trên lịch">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="2" y="3" width="12" height="11" rx="2" stroke="currentColor" strokeWidth="1.4" />
          <path d="M5 1.5V4M11 1.5V4M2 6.5H14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        <input
          type="date"
          className={styles.dateNativeInput}
          aria-label="Chọn ngày trên lịch"
          value={valueIso}
          onChange={event => handlePicker(event.target.value)}
        />
      </span>
    </div>
  )
}

export function RegulationDocumentFormPage() {
  const { documentId } = useParams()
  const access = useSessionAccess()
  const query = useReadQuery(
    `ops-document-edit:${access.userId}:${documentId ?? 'new'}`,
    useCallback(signal => (documentId ? regulationDocumentApi.get(documentId, signal) : Promise.resolve(null)), [documentId]),
  )
  const allowed = access.has(documentId ? 'REGULATION_UPDATE' : 'REGULATION_CREATE')
  return (
    <div className={styles.workspace}>
      <PageHeader
        title={documentId ? 'Chỉnh sửa bản nháp văn bản' : 'Tạo văn bản chính sách mới'}
        description="Lưu dưới dạng bản nháp. Sau khi kiểm tra nội dung và thời hạn hiệu lực, bạn có thể phát hành tại trang chi tiết."
        breadcrumbItems={[{ label: 'Quản lý quy định', to: documentRoot }]}
      />
      {documentId && query.loading && <Loading label="Đang đọc bản nháp…" />}
      {query.error && (
        <Notice title="Chưa đọc được bản nháp" tone="error">
          <p>{query.error.message}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Tải lại</Button>
        </Notice>
      )}
      {query.data && query.data.status !== 'DRAFT' && (
        <Notice title="Phiên bản này chỉ đọc" tone="warning">
          Văn bản đã phát hành hoặc đã ngừng áp dụng không thể sửa trực tiếp. Hãy dùng thao tác “Tạo phiên bản mới” tại trang chi tiết để soạn bản nháp kế tiếp.
        </Notice>
      )}
      {(!documentId || query.data) && (
        <DocumentForm
          key={`${access.userId}:${documentId ?? 'new'}`}
          record={query.data ?? undefined}
          canEdit={allowed && (!documentId || (!query.stale && query.data?.status === 'DRAFT'))}
          onReload={query.retry}
        />
      )}
    </div>
  )
}

function DocumentForm({
  record,
  canEdit,
  onReload,
}: {
  record?: RegulationDocument
  canEdit: boolean
  onReload: () => void
}) {
  const navigate = useNavigate()
  const lock = useRef(false)
  const viAreaRef = useRef<HTMLTextAreaElement>(null)
  const enAreaRef = useRef<HTMLTextAreaElement>(null)

  const [base, setBase] = useState(record?.revision)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<DocumentInput | null>(null)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const [effectiveFromIso, setEffectiveFromIso] = useState(record?.effectiveFrom ?? '')
  const [effectiveFromRaw, setEffectiveFromRaw] = useState(() => isoToVietnameseDate(record?.effectiveFrom ?? ''))
  const [effectiveToIso, setEffectiveToIso] = useState(record?.effectiveTo ?? '')
  const [effectiveToRaw, setEffectiveToRaw] = useState(() => isoToVietnameseDate(record?.effectiveTo ?? ''))

  const [contentVi, setContentVi] = useState(record?.contentVi ?? '')
  const [contentEn, setContentEn] = useState(record?.contentEn ?? '')
  const [lang, setLang] = useState<'vi' | 'en'>('vi')
  const [editorView, setEditorView] = useState<'edit' | 'preview' | 'split'>('edit')

  const guard = useUnsavedFormGuard(dirty, busy)
  const stale = base !== record?.revision

  function applyMarkdown(kind: 'h1' | 'h2' | 'bold' | 'italic' | 'ul' | 'ol') {
    const area = lang === 'vi' ? viAreaRef.current : enAreaRef.current
    const current = lang === 'vi' ? contentVi : contentEn
    const setter = lang === 'vi' ? setContentVi : setContentEn
    if (!area) return

    const start = area.selectionStart ?? current.length
    const end = area.selectionEnd ?? current.length
    const selected = current.slice(start, end)
    let replacement = ''
    let cursorStart = start
    let cursorEnd = end

    if (kind === 'bold') {
      const inner = selected || 'nội dung in đậm'
      replacement = `**${inner}**`
      cursorStart = start + 2
      cursorEnd = cursorStart + inner.length
    } else if (kind === 'italic') {
      const inner = selected || 'nội dung in nghiêng'
      replacement = `*${inner}*`
      cursorStart = start + 1
      cursorEnd = cursorStart + inner.length
    } else if (kind === 'h1' || kind === 'h2') {
      const prefix = kind === 'h1' ? '# ' : '## '
      const inner = selected || 'Tiêu đề mục'
      replacement = `${start > 0 && current[start - 1] !== '\n' ? '\n' : ''}${prefix}${inner}`
      cursorStart = start + replacement.length - inner.length
      cursorEnd = start + replacement.length
    } else if (kind === 'ul' || kind === 'ol') {
      const lines = (selected || 'Mục thứ nhất').split('\n')
      const formatted = lines.map((line, idx) => (kind === 'ul' ? `- ${line}` : `${idx + 1}. ${line}`)).join('\n')
      replacement = `${start > 0 && current[start - 1] !== '\n' ? '\n' : ''}${formatted}`
      cursorStart = start + replacement.length - formatted.length
      cursorEnd = start + replacement.length
    }

    const next = current.slice(0, start) + replacement + current.slice(end)
    setter(next)
    setDirty(true)
    requestAnimationFrame(() => {
      area.focus()
      area.setSelectionRange(cursorStart, cursorEnd)
    })
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current || stale || pending || !canEdit) return
    const form = new FormData(event.currentTarget)
    const get = (key: string) => String(form.get(key) ?? '')

    const parsedFrom = parseVietnameseDateToIso(effectiveFromRaw)
    const parsedTo = effectiveToRaw.trim() ? parseVietnameseDateToIso(effectiveToRaw) : ''

    const errors: Record<string, string> = {}
    if (!effectiveFromRaw.trim() || !parsedFrom) {
      errors.effectiveFrom = 'Nhập ngày theo định dạng dd/mm/yyyy (ví dụ: 01/06/2027).'
    }
    if (effectiveToRaw.trim() && parsedTo === null) {
      errors.effectiveTo = 'Nhập ngày theo định dạng dd/mm/yyyy (ví dụ: 31/12/2027).'
    }

    const input: DocumentInput = {
      documentCode: get('documentCode').trim(),
      titleVi: get('titleVi').trim(),
      titleEn: get('titleEn').trim() || null,
      scope: get('scope') as DocumentInput['scope'],
      contentVi,
      contentEn: contentEn.trim() ? contentEn : null,
      contentFormat: 'MARKDOWN',
      effectiveFrom: parsedFrom || '',
      effectiveTo: parsedTo || null,
    }

    for (const key of ['titleVi', 'titleEn', 'contentVi', 'contentEn'] as const) {
      if (input[key] && unsafeDocumentText(input[key])) {
        errors[key] = 'Văn bản không hỗ trợ thẻ HTML (<), ký tự &, hoặc liên kết Markdown ([).'
      }
    }
    if (!input.documentCode || !/^[A-Z0-9][A-Z0-9_.-]{0,59}$/.test(input.documentCode)) {
      errors.documentCode = 'Mã văn bản chỉ gồm chữ in hoa, số và các ký tự _, ., -.'
    }
    if (!input.titleVi) errors.titleVi = 'Nhập tiêu đề tiếng Việt.'
    if (!input.contentVi.trim()) errors.contentVi = 'Nhập nội dung tiếng Việt.'
    if (input.effectiveFrom && input.effectiveTo && input.effectiveTo <= input.effectiveFrom) {
      errors.effectiveTo = 'Ngày hết hiệu lực phải sau ngày bắt đầu hiệu lực.'
    }

    setFieldErrors(errors)
    if (Object.keys(errors).length) return

    lock.current = true
    setBusy(true)
    setError('')
    try {
      const saved = await regulationDocumentApi.save(input, record)
      guard.allowLeave()
      navigate(documentUrl(saved.id))
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) setPending(input)
      if (cause instanceof ApiError && cause.status === 409) onReload()
      setError(regulationDocumentErrorMessage(cause, 'Chưa lưu được văn bản.'))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function reconcile() {
    if (!pending || lock.current) return
    lock.current = true
    setBusy(true)
    try {
      if (record) {
        const current = await regulationDocumentApi.get(record.id)
        if (current.revision > (base ?? -1) && sameDocumentInput(current, pending)) {
          guard.allowLeave()
          navigate(documentUrl(record.id))
          return
        }
        if (current.revision === base) {
          setPending(null)
          setError('Bản nháp vẫn ở phiên bản trước. Đối chiếu nội dung trước khi gửi lại.')
          return
        }
      }
      setError('Chưa xác minh được lần lưu. Kiểm tra nhóm phiên bản trong danh sách trước khi tạo hoặc cập nhật lại.')
    } catch (cause) {
      setError(regulationDocumentErrorMessage(cause, 'Chưa đọc được dữ liệu hiện hành.'))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const activeContent = lang === 'vi' ? contentVi : contentEn

  return (
    <Panel>
      {guard.prompt}
      {error && <Notice title="Chưa hoàn tất lưu văn bản" tone="warning" role="alert">{error}</Notice>}
      {pending && (
        <Notice title="Cần đối chiếu kết quả lưu trước khi gửi lại" tone="warning">
          <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => void reconcile()}>
            Đối chiếu bản ghi
          </Button>
        </Notice>
      )}
      {stale && (
        <Notice title="Phiên bản bản nháp đã thay đổi" tone="warning">
          <p>Đối chiếu với nội dung hiện hành trước khi dùng phiên bản mới. Nội dung bạn đang nhập vẫn được giữ.</p>
          <Button tone="secondary" size="compact" autoWidth disabled={!canEdit || !!pending} onClick={() => setBase(record?.revision)}>
            Dùng phiên bản hiện hành
          </Button>
        </Notice>
      )}

      <form onSubmit={event => void save(event)} onChange={() => setDirty(true)}>
        <fieldset disabled={busy || !canEdit} className={styles.form}>
          <section className={styles.formSection}>
            <h2>A. Định danh văn bản</h2>
            <Field
              htmlFor="reg-doc-code"
              label="Mã văn bản *"
              error={fieldErrors.documentCode}
              hint={record ? 'Mã văn bản cố định theo họ phiên bản.' : 'Chữ in hoa, số và _, ., -. Ví dụ: REG-SAFETY-01.'}
            >
              <input
                id="reg-doc-code"
                name="documentCode"
                required
                pattern={String.raw`[A-Z0-9][A-Z0-9_.\-]{0,59}`}
                maxLength={60}
                readOnly={!!record}
                defaultValue={record?.documentCode ?? ''}
              />
            </Field>
            <Field htmlFor="reg-doc-title" label="Tiêu đề tiếng Việt *" error={fieldErrors.titleVi}>
              <input id="reg-doc-title" name="titleVi" required maxLength={250} defaultValue={record?.titleVi ?? ''} />
            </Field>
            <Field htmlFor="reg-doc-title-en" label="Tiêu đề tiếng Anh (không bắt buộc)" error={fieldErrors.titleEn}>
              <input id="reg-doc-title-en" name="titleEn" maxLength={250} defaultValue={record?.titleEn ?? ''} />
            </Field>
          </section>

          <section className={styles.formSection}>
            <h2>B. Phạm vi và thời hạn áp dụng</h2>
            <Field htmlFor="reg-doc-scope" label="Phạm vi áp dụng *">
              <select id="reg-doc-scope" name="scope" defaultValue={record?.scope ?? ''} required>
                <option value="">Chọn phạm vi</option>
                {Object.entries(documentScope).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </Field>
            <div className={styles.fieldPair}>
              <Field
                htmlFor="reg-doc-from"
                label="Hiệu lực từ *"
                error={fieldErrors.effectiveFrom}
                hint="Định dạng dd/mm/yyyy."
              >
                <VietnameseDateField
                  id="reg-doc-from"
                  name="effectiveFrom"
                  required
                  valueIso={effectiveFromIso}
                  onChange={(iso, raw) => {
                    setEffectiveFromIso(iso)
                    setEffectiveFromRaw(raw)
                    setDirty(true)
                    setFieldErrors(prev => ({ ...prev, effectiveFrom: '' }))
                  }}
                />
              </Field>
              <Field
                htmlFor="reg-doc-to"
                label="Hết hiệu lực từ (không bắt buộc)"
                error={fieldErrors.effectiveTo}
                hint={effectiveToIso ? `Không áp dụng từ ${documentDate(effectiveToIso)}.` : 'Định dạng dd/mm/yyyy · Không áp dụng từ ngày này.'}
              >
                <VietnameseDateField
                  id="reg-doc-to"
                  name="effectiveTo"
                  valueIso={effectiveToIso}
                  onChange={(iso, raw) => {
                    setEffectiveToIso(iso)
                    setEffectiveToRaw(raw)
                    setDirty(true)
                    setFieldErrors(prev => ({ ...prev, effectiveTo: '' }))
                  }}
                />
              </Field>
            </div>
          </section>

          <section className={styles.formSection}>
            <div className={styles.editorHeader}>
              <h2>C. Nội dung văn bản</h2>
              <div className={styles.actions}>
                <div className={styles.actions} role="group" aria-label="Ngôn ngữ nội dung">
                  <Button
                    type="button"
                    size="compact"
                    autoWidth
                    tone={lang === 'vi' ? 'primary' : 'secondary'}
                    aria-pressed={lang === 'vi'}
                    onClick={() => setLang('vi')}
                  >
                    Tiếng Việt *
                  </Button>
                  <Button
                    type="button"
                    size="compact"
                    autoWidth
                    tone={lang === 'en' ? 'primary' : 'secondary'}
                    aria-pressed={lang === 'en'}
                    onClick={() => setLang('en')}
                  >
                    Tiếng Anh
                  </Button>
                </div>
                <div className={styles.actions} role="group" aria-label="Chế độ hiển thị soạn thảo">
                  <Button
                    type="button"
                    size="compact"
                    autoWidth
                    tone={editorView === 'edit' ? 'primary' : 'secondary'}
                    aria-pressed={editorView === 'edit'}
                    onClick={() => setEditorView('edit')}
                  >
                    Soạn thảo
                  </Button>
                  <Button
                    type="button"
                    size="compact"
                    autoWidth
                    tone={editorView === 'preview' ? 'primary' : 'secondary'}
                    aria-pressed={editorView === 'preview'}
                    onClick={() => setEditorView('preview')}
                  >
                    Xem trước
                  </Button>
                  <Button
                    type="button"
                    size="compact"
                    autoWidth
                    tone={editorView === 'split' ? 'primary' : 'secondary'}
                    aria-pressed={editorView === 'split'}
                    onClick={() => setEditorView('split')}
                  >
                    Song song
                  </Button>
                </div>
              </div>
            </div>

            {editorView !== 'preview' && (
              <div className={styles.markdownToolbar} role="toolbar" aria-label="Định dạng Markdown an toàn">
                <button type="button" className={styles.toolbarBtn} onClick={() => applyMarkdown('h1')}>Tiêu đề 1</button>
                <button type="button" className={styles.toolbarBtn} onClick={() => applyMarkdown('h2')}>Tiêu đề 2</button>
                <button type="button" className={styles.toolbarBtn} onClick={() => applyMarkdown('bold')}>In đậm</button>
                <button type="button" className={styles.toolbarBtn} onClick={() => applyMarkdown('italic')}>In nghiêng</button>
                <button type="button" className={styles.toolbarBtn} onClick={() => applyMarkdown('ul')}>Danh sách</button>
                <button type="button" className={styles.toolbarBtn} onClick={() => applyMarkdown('ol')}>Đánh số</button>
                <span className={styles.charCount}>
                  {activeContent.length.toLocaleString('vi-VN')} / {MAX_CONTENT_LENGTH.toLocaleString('vi-VN')} ký tự
                </span>
              </div>
            )}

            <div className={editorView === 'split' ? styles.editorSplit : undefined}>
              <div hidden={editorView === 'preview'}>
                <div hidden={lang !== 'vi'}>
                  <Field
                    htmlFor="reg-doc-body"
                    label="Nội dung tiếng Việt *"
                    error={fieldErrors.contentVi}
                    hint="Hỗ trợ Markdown văn bản (# tiêu đề, **in đậm**, *in nghiêng*, danh sách). Không hỗ trợ thẻ HTML hoặc liên kết chủ động."
                  >
                    <textarea
                      ref={viAreaRef}
                      id="reg-doc-body"
                      name="contentVi"
                      rows={12}
                      maxLength={MAX_CONTENT_LENGTH}
                      required
                      value={contentVi}
                      onChange={event => {
                        setContentVi(event.target.value)
                        setDirty(true)
                        if (fieldErrors.contentVi) setFieldErrors(prev => ({ ...prev, contentVi: '' }))
                      }}
                    />
                  </Field>
                </div>
                <div hidden={lang !== 'en'}>
                  <Field
                    htmlFor="reg-doc-body-en"
                    label="Nội dung tiếng Anh (không bắt buộc)"
                    error={fieldErrors.contentEn}
                    hint="Hỗ trợ cùng cú pháp Markdown an toàn như bản tiếng Việt."
                  >
                    <textarea
                      ref={enAreaRef}
                      id="reg-doc-body-en"
                      name="contentEn"
                      rows={12}
                      maxLength={MAX_CONTENT_LENGTH}
                      value={contentEn}
                      onChange={event => {
                        setContentEn(event.target.value)
                        setDirty(true)
                        if (fieldErrors.contentEn) setFieldErrors(prev => ({ ...prev, contentEn: '' }))
                      }}
                    />
                  </Field>
                </div>
              </div>

              {editorView !== 'edit' && (
                <div className={styles.previewCanvas} aria-label="Xem trước nội dung văn bản">
                  <p className={styles.previewLabel}>
                    Xem trước · {lang === 'vi' ? 'Tiếng Việt' : 'Tiếng Anh'}
                  </p>
                  <SafeMarkdown
                    content={activeContent}
                    emptyLabel={lang === 'vi' ? 'Nhập nội dung tiếng Việt để xem trước.' : 'Chưa nhập nội dung tiếng Anh.'}
                  />
                </div>
              )}
            </div>
          </section>

          <div className={styles.actions}>
            <Button type="submit" busy={busy} disabled={stale || !!pending}>
              Lưu bản nháp
            </Button>
          </div>
        </fieldset>
      </form>
    </Panel>
  )
}
