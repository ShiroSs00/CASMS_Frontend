import { AdminShell } from '@/shared/ui/admin-shell'
import { useCallback, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { VietnameseDateField } from '@/shared/components/DateTime24Field'
import { Button, Field, Loading, Notice, PageHeader, Panel, SafeMarkdown, useUnsavedFormGuard } from '@/shared/ui'
import { regulationDocumentApi } from '../api/regulation-document-api'
import {
  documentDate,
  documentRoot,
  documentScope,
  documentUrl,
  isoToVietnameseDate,
  parseVietnameseDateToIso,
  reconcileDocumentDraftSave,
  regulationDocumentErrorMessage,
  unsafeDocumentText,
  type DocumentInput,
  type RegulationDocument,
} from '../model/regulation-document'
import { hasUnsupportedLegacyMarkdown } from '../model/markdown-wysiwyg'
import {
  PolicyWysiwygEditor,
  type PolicyEditorHandle,
  type WysiwygCommand,
} from '../components/PolicyWysiwygEditor'
import styles from '../components/RegulationDocument.module.css'

const MAX_CONTENT_LENGTH = 100_000

function RegulationDocumentFormPageContent() {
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
        description="Soạn thảo trực quan và lưu dưới dạng bản nháp. Sau khi kiểm tra nội dung và thời hạn hiệu lực, bạn có thể phát hành tại trang chi tiết."
        breadcrumbItems={[{ label: 'Văn bản chính sách', to: documentRoot }]}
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
  const viEditorRef = useRef<PolicyEditorHandle>(null)
  const enEditorRef = useRef<PolicyEditorHandle>(null)

  const initialVi = record?.contentVi ?? ''
  const initialEn = record?.contentEn ?? ''

  const [base, setBase] = useState(record?.revision)
  const [formResetKey, setFormResetKey] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<DocumentInput | null>(null)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const [effectiveFromIso, setEffectiveFromIso] = useState(record?.effectiveFrom ?? '')
  const [effectiveFromRaw, setEffectiveFromRaw] = useState(() => isoToVietnameseDate(record?.effectiveFrom ?? ''))
  const [effectiveFromIncomplete, setEffectiveFromIncomplete] = useState(false)
  const [effectiveToIso, setEffectiveToIso] = useState(record?.effectiveTo ?? '')
  const [effectiveToRaw, setEffectiveToRaw] = useState(() => isoToVietnameseDate(record?.effectiveTo ?? ''))
  const [effectiveToIncomplete, setEffectiveToIncomplete] = useState(false)

  const [contentVi, setContentVi] = useState(initialVi)
  const [contentEn, setContentEn] = useState(initialEn)
  const [viTouched, setViTouched] = useState(false)
  const [enTouched, setEnTouched] = useState(false)

  const [viUndoStack, setViUndoStack] = useState<string[]>([])
  const [viRedoStack, setViRedoStack] = useState<string[]>([])
  const [enUndoStack, setEnUndoStack] = useState<string[]>([])
  const [enRedoStack, setEnRedoStack] = useState<string[]>([])

  const [lang, setLang] = useState<'vi' | 'en' | 'bilingual'>('vi')
  const [focusedLang, setFocusedLang] = useState<'vi' | 'en'>('vi')
  const hasLegacyMarkdown = hasUnsupportedLegacyMarkdown(initialVi) || hasUnsupportedLegacyMarkdown(initialEn)
  const [editorMode, setEditorMode] = useState<'visual' | 'source' | 'preview'>(
    hasLegacyMarkdown ? 'source' : 'visual',
  )

  const activeTarget: 'vi' | 'en' = lang === 'en' ? 'en' : lang === 'vi' ? 'vi' : focusedLang

  function updateContent(target: 'vi' | 'en', nextValue: string) {
    if (target === 'vi') {
      if (nextValue === contentVi) return
      setViUndoStack(prev => [...prev.slice(-29), contentVi])
      setViRedoStack([])
      setContentVi(nextValue)
      setViTouched(true)
      if (fieldErrors.contentVi) setFieldErrors(prev => ({ ...prev, contentVi: '' }))
    } else {
      if (nextValue === contentEn) return
      setEnUndoStack(prev => [...prev.slice(-29), contentEn])
      setEnRedoStack([])
      setContentEn(nextValue)
      setEnTouched(true)
      if (fieldErrors.contentEn) setFieldErrors(prev => ({ ...prev, contentEn: '' }))
    }
    setDirty(true)
  }

  function handleUndo(target: 'vi' | 'en' = activeTarget) {
    if (target === 'vi' && viUndoStack.length > 0) {
      const previous = viUndoStack[viUndoStack.length - 1]
      setViUndoStack(prev => prev.slice(0, -1))
      setViRedoStack(prev => [...prev, contentVi])
      setContentVi(previous)
      setViTouched(true)
      setDirty(true)
    } else if (target === 'en' && enUndoStack.length > 0) {
      const previous = enUndoStack[enUndoStack.length - 1]
      setEnUndoStack(prev => prev.slice(0, -1))
      setEnRedoStack(prev => [...prev, contentEn])
      setContentEn(previous)
      setEnTouched(true)
      setDirty(true)
    }
  }

  function handleRedo(target: 'vi' | 'en' = activeTarget) {
    if (target === 'vi' && viRedoStack.length > 0) {
      const restored = viRedoStack[viRedoStack.length - 1]
      setViRedoStack(prev => prev.slice(0, -1))
      setViUndoStack(prev => [...prev, contentVi])
      setContentVi(restored)
      setViTouched(true)
      setDirty(true)
    } else if (target === 'en' && enRedoStack.length > 0) {
      const restored = enRedoStack[enRedoStack.length - 1]
      setEnRedoStack(prev => prev.slice(0, -1))
      setEnUndoStack(prev => [...prev, contentEn])
      setContentEn(restored)
      setEnTouched(true)
      setDirty(true)
    }
  }

  function handleCommand(cmd: WysiwygCommand) {
    if (editorMode !== 'visual') return
    const handle = activeTarget === 'en' ? enEditorRef.current : viEditorRef.current
    handle?.applyCommand(cmd)
  }

  const guard = useUnsavedFormGuard(dirty, busy)
  const stale = base !== record?.revision

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current || stale || pending || !canEdit) return
    const form = new FormData(event.currentTarget)
    const get = (key: string) => String(form.get(key) ?? '')

    const parsedFrom = effectiveFromIncomplete ? '' : (effectiveFromIso || parseVietnameseDateToIso(effectiveFromRaw) || '')
    const parsedTo = effectiveToIncomplete
      ? ''
      : effectiveToRaw.trim()
        ? (effectiveToIso || parseVietnameseDateToIso(effectiveToRaw))
        : ''

    const errors: Record<string, string> = {}
    if (!parsedFrom) {
      errors.effectiveFrom = 'Nhập ngày theo định dạng dd/MM/yyyy (ví dụ: 01/06/2027).'
    }
    if ((effectiveToIncomplete || effectiveToRaw.trim()) && !parsedTo) {
      errors.effectiveTo = 'Nhập ngày theo định dạng dd/MM/yyyy (ví dụ: 31/12/2027).'
    }

    // Preserve exact original Markdown byte-for-byte if a language document was untouched.
    const finalContentVi = viTouched ? contentVi : initialVi
    const finalContentEn = enTouched ? contentEn : initialEn

    const input: DocumentInput = {
      documentCode: get('documentCode').trim(),
      titleVi: get('titleVi').trim(),
      titleEn: get('titleEn').trim() || null,
      scope: get('scope') as DocumentInput['scope'],
      contentVi: finalContentVi,
      contentEn: finalContentEn.trim() ? finalContentEn : null,
      contentFormat: 'MARKDOWN',
      effectiveFrom: parsedFrom,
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
        const outcome = reconcileDocumentDraftSave(pending, base ?? -1, current)
        if (outcome.verdict === 'APPLIED') {
          guard.allowLeave()
          navigate(documentUrl(record.id))
          return
        }
        setError(outcome.message)
        onReload()
        return
      }
      setError('Chưa xác minh được lần lưu. Kiểm tra nhóm phiên bản trong danh sách trước khi tạo hoặc cập nhật lại.')
    } catch (cause) {
      setError(regulationDocumentErrorMessage(cause, 'Chưa đọc được dữ liệu hiện hành.'))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function reloadFromLatestRecord() {
    if (!record) return
    setEffectiveFromIso(record.effectiveFrom ?? '')
    setEffectiveFromRaw(isoToVietnameseDate(record.effectiveFrom ?? ''))
    setEffectiveFromIncomplete(false)
    setEffectiveToIso(record.effectiveTo ?? '')
    setEffectiveToRaw(isoToVietnameseDate(record.effectiveTo ?? ''))
    setEffectiveToIncomplete(false)
    setContentVi(record.contentVi ?? '')
    setContentEn(record.contentEn ?? '')
    setViTouched(false)
    setEnTouched(false)
    setViUndoStack([])
    setViRedoStack([])
    setEnUndoStack([])
    setEnRedoStack([])
    setBase(record.revision)
    setDirty(false)
    setError('')
    setFieldErrors({})
    setFormResetKey(k => k + 1)
  }

  return (
    <div>
      {guard.prompt}
      {error && <Notice title="Chưa hoàn tất lưu văn bản" tone="warning" role="alert">{error}</Notice>}
      {pending && (
        <Notice title="Cần đối chiếu kết quả lưu trước khi gửi lại" tone="warning">
          <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => void reconcile()}>
            Đối chiếu bản ghi
          </Button>
        </Notice>
      )}
      {stale && record && (
        <Notice title="Phiên bản bản nháp đã thay đổi" tone="warning" role="alert">
          <p>
            Máy chủ hiện có bản dữ liệu <strong>revision {record.revision}</strong> với tiêu đề{' '}
            <strong>“{record.titleVi}”</strong> (phạm vi: {documentScope[record.scope]}, hiệu lực:{' '}
            {documentDate(record.effectiveFrom)} – {documentDate(record.effectiveTo)}). Hãy chọn tải lại dữ liệu mới
            nhất hoặc xác nhận ghi đè có chủ đích.
          </p>
          <div className={styles.actions}>
            <Button tone="primary" size="compact" autoWidth disabled={!canEdit || !!pending} onClick={reloadFromLatestRecord}>
              Tải lại nội dung mới nhất
            </Button>
            <Button tone="secondary" size="compact" autoWidth disabled={!canEdit || !!pending} onClick={() => setBase(record.revision)}>
              Giữ nội dung đang soạn và ghi đè
            </Button>
          </div>
        </Notice>
      )}

      <form key={formResetKey} onSubmit={event => void save(event)} onChange={() => setDirty(true)}>
        <fieldset disabled={busy || !canEdit} className={styles.form}>
          <div className={styles.docEditorShell}>
            {/* Primary writing surface (left, prioritized) */}
            <div className={styles.docWritingColumn}>
              <Panel>
                <div className={styles.editorHeader}>
                  <div className={styles.actions} role="group" aria-label="Ngôn ngữ soạn thảo">
                    <Button
                      type="button"
                      size="compact"
                      autoWidth
                      tone={lang === 'vi' ? 'primary' : 'secondary'}
                      aria-pressed={lang === 'vi'}
                      onClick={() => { setLang('vi'); setFocusedLang('vi') }}
                    >
                      Tiếng Việt *
                    </Button>
                    <Button
                      type="button"
                      size="compact"
                      autoWidth
                      tone={lang === 'en' ? 'primary' : 'secondary'}
                      aria-pressed={lang === 'en'}
                      onClick={() => { setLang('en'); setFocusedLang('en') }}
                    >
                      English
                    </Button>
                    <Button
                      type="button"
                      size="compact"
                      autoWidth
                      tone={lang === 'bilingual' ? 'primary' : 'secondary'}
                      aria-pressed={lang === 'bilingual'}
                      onClick={() => setLang('bilingual')}
                    >
                      Song ngữ
                    </Button>
                  </div>

                  <div className={styles.actions} role="group" aria-label="Chế độ hiển thị nội dung">
                    <Button
                      type="button"
                      size="compact"
                      autoWidth
                      tone={editorMode === 'visual' ? 'primary' : 'secondary'}
                      aria-pressed={editorMode === 'visual'}
                      onClick={() => setEditorMode('visual')}
                    >
                      Trực quan
                    </Button>
                    <Button
                      type="button"
                      size="compact"
                      autoWidth
                      tone={editorMode === 'source' ? 'primary' : 'secondary'}
                      aria-pressed={editorMode === 'source'}
                      onClick={() => setEditorMode('source')}
                    >
                      Mã Markdown
                    </Button>
                    <Button
                      type="button"
                      size="compact"
                      autoWidth
                      tone={editorMode === 'preview' ? 'primary' : 'secondary'}
                      aria-pressed={editorMode === 'preview'}
                      onClick={() => setEditorMode('preview')}
                    >
                      Xem trước
                    </Button>
                  </div>
                </div>

                {hasLegacyMarkdown && (
                  <Notice title="Văn bản có cú pháp Markdown nâng cao" tone="info">
                    Để giữ nguyên định dạng gốc, trình soạn thảo mặc định mở ở chế độ Mã Markdown. Nội dung chưa chỉnh sửa sẽ được giữ nguyên hoàn toàn khi lưu.
                  </Notice>
                )}

                {editorMode === 'visual' && (
                  <div className={styles.markdownToolbar} role="toolbar" aria-label="Công cụ định dạng văn bản trực quan">
                    <button
                      type="button"
                      className={styles.toolbarBtn}
                      disabled={(activeTarget === 'en' ? enUndoStack.length : viUndoStack.length) === 0}
                      onClick={() => handleUndo(activeTarget)}
                    >
                      Hoàn tác
                    </button>
                    <button
                      type="button"
                      className={styles.toolbarBtn}
                      disabled={(activeTarget === 'en' ? enRedoStack.length : viRedoStack.length) === 0}
                      onClick={() => handleRedo(activeTarget)}
                    >
                      Làm lại
                    </button>
                    <button type="button" className={styles.toolbarBtn} onMouseDown={e => e.preventDefault()} onClick={() => handleCommand('p')}>Đoạn văn</button>
                    <button type="button" className={styles.toolbarBtn} onMouseDown={e => e.preventDefault()} onClick={() => handleCommand('h1')}>Tiêu đề 1</button>
                    <button type="button" className={styles.toolbarBtn} onMouseDown={e => e.preventDefault()} onClick={() => handleCommand('h2')}>Tiêu đề 2</button>
                    <button type="button" className={styles.toolbarBtn} onMouseDown={e => e.preventDefault()} onClick={() => handleCommand('bold')}>In đậm</button>
                    <button type="button" className={styles.toolbarBtn} onMouseDown={e => e.preventDefault()} onClick={() => handleCommand('italic')}>In nghiêng</button>
                    <button type="button" className={styles.toolbarBtn} onMouseDown={e => e.preventDefault()} onClick={() => handleCommand('ul')}>Danh sách</button>
                    <button type="button" className={styles.toolbarBtn} onMouseDown={e => e.preventDefault()} onClick={() => handleCommand('ol')}>Đánh số</button>
                    {lang === 'bilingual' && (
                      <span className={styles.toolbarActiveTarget}>
                        Đang định dạng: {activeTarget === 'en' ? 'English' : 'Tiếng Việt'}
                      </span>
                    )}
                  </div>
                )}

                <div className={lang === 'bilingual' ? styles.bilingualGrid : undefined}>
                  {(lang === 'vi' || lang === 'bilingual') && (
                    <div className={styles.langCard}>
                      <div className={styles.langCardHeader}>
                        <label className={styles.langLabel} htmlFor="reg-doc-body">
                          Nội dung Tiếng Việt *
                        </label>
                        <span className={styles.charCount}>
                          {contentVi.length.toLocaleString('vi-VN')} / {MAX_CONTENT_LENGTH.toLocaleString('vi-VN')} ký tự
                        </span>
                      </div>

                      {editorMode === 'visual' && (
                        <PolicyWysiwygEditor
                          ref={viEditorRef}
                          id="reg-doc-body"
                          ariaLabel="Nội dung Tiếng Việt"
                          placeholder="Nhập nội dung chính sách tiếng Việt…"
                          value={contentVi}
                          disabled={busy || !canEdit}
                          onFocus={() => setFocusedLang('vi')}
                          onChange={next => updateContent('vi', next)}
                          onUndoShortcut={() => handleUndo('vi')}
                          onRedoShortcut={() => handleRedo('vi')}
                        />
                      )}

                      {editorMode === 'source' && (
                        <textarea
                          id="reg-doc-body"
                          name="contentVi"
                          rows={14}
                          maxLength={MAX_CONTENT_LENGTH}
                          value={contentVi}
                          onFocus={() => setFocusedLang('vi')}
                          onChange={event => updateContent('vi', event.target.value)}
                        />
                      )}

                      {editorMode === 'preview' && (
                        <div className={styles.previewCanvas} aria-label="Xem trước Tiếng Việt">
                          <SafeMarkdown content={contentVi} emptyLabel="Nhập nội dung tiếng Việt để xem trước." />
                        </div>
                      )}

                      {fieldErrors.contentVi && (
                        <p role="alert" style={{ color: 'var(--danger, #b42318)', fontSize: 'var(--text-xs)', margin: 0 }}>
                          {fieldErrors.contentVi}
                        </p>
                      )}
                    </div>
                  )}

                  {(lang === 'en' || lang === 'bilingual') && (
                    <div className={styles.langCard}>
                      <div className={styles.langCardHeader}>
                        <label className={styles.langLabel} htmlFor="reg-doc-body-en">
                          Nội dung English (không bắt buộc)
                        </label>
                        <span className={styles.charCount}>
                          {contentEn.length.toLocaleString('vi-VN')} / {MAX_CONTENT_LENGTH.toLocaleString('vi-VN')} ký tự
                        </span>
                      </div>

                      {editorMode === 'visual' && (
                        <PolicyWysiwygEditor
                          ref={enEditorRef}
                          id="reg-doc-body-en"
                          ariaLabel="Nội dung English"
                          placeholder="Enter English policy content (optional)…"
                          value={contentEn}
                          disabled={busy || !canEdit}
                          onFocus={() => setFocusedLang('en')}
                          onChange={next => updateContent('en', next)}
                          onUndoShortcut={() => handleUndo('en')}
                          onRedoShortcut={() => handleRedo('en')}
                        />
                      )}

                      {editorMode === 'source' && (
                        <textarea
                          id="reg-doc-body-en"
                          name="contentEn"
                          rows={14}
                          maxLength={MAX_CONTENT_LENGTH}
                          value={contentEn}
                          onFocus={() => setFocusedLang('en')}
                          onChange={event => updateContent('en', event.target.value)}
                        />
                      )}

                      {editorMode === 'preview' && (
                        <div className={styles.previewCanvas} aria-label="Xem trước English">
                          <SafeMarkdown content={contentEn} emptyLabel="Chưa nhập nội dung tiếng Anh." />
                        </div>
                      )}

                      {fieldErrors.contentEn && (
                        <p role="alert" style={{ color: 'var(--danger, #b42318)', fontSize: 'var(--text-xs)', margin: 0 }}>
                          {fieldErrors.contentEn}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className={styles.docActionBar}>
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={busy}
                    onClick={() => navigate(record ? documentUrl(record.id) : documentRoot)}
                  >
                    Hủy
                  </Button>
                  <Button type="submit" size="compact" autoWidth busy={busy} disabled={stale || !!pending}>
                    Lưu bản nháp
                  </Button>
                </div>
              </Panel>
            </div>

            {/* Compact metadata sidebar (right on desktop) */}
            <aside className={styles.docMetaSidebar} aria-label="Thông tin định danh và hiệu lực văn bản">
              <Panel title="Thông tin văn bản">
                <div className={styles.formSection}>
                  <Field
                    htmlFor="reg-doc-code"
                    label="Mã văn bản *"
                    error={fieldErrors.documentCode}
                    hint={record ? 'Cố định theo họ phiên bản.' : 'VD: REG-SAFETY-01'}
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
                  <Field htmlFor="reg-doc-title-en" label="Tiêu đề tiếng Anh" error={fieldErrors.titleEn}>
                    <input id="reg-doc-title-en" name="titleEn" maxLength={250} defaultValue={record?.titleEn ?? ''} />
                  </Field>
                  <Field htmlFor="reg-doc-scope" label="Phạm vi áp dụng *">
                    <select id="reg-doc-scope" name="scope" defaultValue={record?.scope ?? ''} required>
                      <option value="">Chọn phạm vi</option>
                      {Object.entries(documentScope).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </Field>
                </div>
              </Panel>

              <Panel title="Thời hạn hiệu lực">
                <div className={styles.formSection}>
                  <VietnameseDateField
                    id="reg-doc-from"
                    name="effectiveFrom"
                    label="Hiệu lực từ *"
                    required
                    value={effectiveFromIso}
                    error={fieldErrors.effectiveFrom}
                    hint="Định dạng dd/MM/yyyy."
                    onDraftChange={raw => {
                      setEffectiveFromRaw(raw)
                      setDirty(true)
                    }}
                    onIncompleteChange={setEffectiveFromIncomplete}
                    onChange={(iso, raw) => {
                      setEffectiveFromIso(iso)
                      setEffectiveFromRaw(raw)
                      setDirty(true)
                      setFieldErrors(prev => ({ ...prev, effectiveFrom: '' }))
                    }}
                  />
                  <VietnameseDateField
                    id="reg-doc-to"
                    name="effectiveTo"
                    label="Hết hiệu lực từ (tùy chọn)"
                    value={effectiveToIso}
                    error={fieldErrors.effectiveTo}
                    hint={
                      effectiveToIso
                        ? `Hết hiệu lực từ ${documentDate(effectiveToIso)} · Không còn áp dụng từ ngày này.`
                        : 'Không còn áp dụng từ ngày này.'
                    }
                    onDraftChange={raw => {
                      setEffectiveToRaw(raw)
                      setDirty(true)
                    }}
                    onIncompleteChange={setEffectiveToIncomplete}
                    onChange={(iso, raw) => {
                      setEffectiveToIso(iso)
                      setEffectiveToRaw(raw)
                      setDirty(true)
                      setFieldErrors(prev => ({ ...prev, effectiveTo: '' }))
                    }}
                  />
                </div>
              </Panel>
            </aside>
          </div>
        </fieldset>
      </form>
    </div>
  )
}

export function RegulationDocumentFormPage() { return <AdminShell><RegulationDocumentFormPageContent /></AdminShell> }
