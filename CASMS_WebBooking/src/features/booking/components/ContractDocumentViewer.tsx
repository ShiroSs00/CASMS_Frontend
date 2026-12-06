import { useEffect, useRef, useState } from 'react'
import { Button, Modal, Notice } from '@/shared/ui'
import {
  CONTRACT_IFRAME_SANDBOX,
  hashContractDocument,
  prepareIsolatedContractHtml,
} from '../api/contract-document-api'

type ViewerResult = {
  scope: string
  attempt: number
  html: string | null
  error: string
}

export function ContractDocumentViewer({
  open,
  scopeKey,
  title = 'Hợp đồng dịch vụ vận chuyển hải trình',
  bookingReference,
  contractStatus,
  contractDocumentReference,
  loadHtml,
  onClose,
  onDocumentLoaded,
}: {
  open: boolean
  scopeKey: string
  title?: string
  bookingReference?: string | null
  contractStatus?: string | null
  contractDocumentReference?: string | null
  loadHtml: (signal: AbortSignal) => Promise<string>
  onClose: () => void
  onDocumentLoaded?: (docHash: string) => void
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const loadRef = useRef(loadHtml)
  const loadedCallbackRef = useRef(onDocumentLoaded)
  const [attempt, setAttempt] = useState(0)
  const [printErrorState, setPrintErrorState] = useState<{ key: string; message: string }>({ key: '', message: '' })
  const [result, setResult] = useState<ViewerResult | null>(null)

  useEffect(() => {
    loadRef.current = loadHtml
    loadedCallbackRef.current = onDocumentLoaded
  })

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    let active = true
    void loadRef.current(controller.signal).then(rawHtml => {
      if (!active || controller.signal.aborted) return
      const isolated = prepareIsolatedContractHtml(rawHtml)
      const docHash = hashContractDocument(rawHtml)
      setResult({ scope: scopeKey, attempt, html: isolated, error: '' })
      loadedCallbackRef.current?.(docHash)
    }).catch((reason: unknown) => {
      if (!active || controller.signal.aborted) return
      const message = reason instanceof Error && reason.message
        ? reason.message
        : 'Chưa tải được nội dung hợp đồng từ hệ thống. Vui lòng thử lại.'
      setResult({ scope: scopeKey, attempt, html: null, error: message })
    })
    return () => {
      active = false
      controller.abort()
    }
  }, [open, scopeKey, attempt])

  if (!open) return null

  const activeKey = `${scopeKey}:${attempt}`
  const printError = printErrorState.key === activeKey ? printErrorState.message : ''
  const matched = result && result.scope === scopeKey && result.attempt === attempt ? result : null
  const current = matched
    ? { html: matched.html, error: matched.error, loading: false }
    : { html: null, error: '', loading: true }

  function handlePrint() {
    setPrintErrorState({ key: activeKey, message: '' })
    const win = iframeRef.current?.contentWindow
    if (!win) {
      setPrintErrorState({ key: activeKey, message: 'Khung hợp đồng chưa sẵn sàng để in. Vui lòng đợi tải xong hoặc thử lại.' })
      return
    }
    try {
      win.focus()
      win.print()
    } catch {
      setPrintErrorState({ key: activeKey, message: 'Trình duyệt không mở được hộp thoại in từ khung hợp đồng. Vui lòng thử lại.' })
    }
  }

  return (
    <Modal
      title={bookingReference ? `${title} · ${bookingReference}` : title}
      onClose={onClose}
      footer={
        <>
          <Button tone="secondary" onClick={onClose}>Đóng</Button>
          {current.error && (
            <Button tone="secondary" onClick={() => setAttempt(v => v + 1)}>
              Tải lại hợp đồng
            </Button>
          )}
          <Button
            tone="primary"
            disabled={current.loading || !current.html}
            onClick={handlePrint}
          >
            In hợp đồng / Lưu PDF
          </Button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: '12px' }}>
        <Notice title="Bản hợp đồng kết xuất trực tiếp từ hồ sơ đặt chỗ hiện hành" tone="info">
          <p>
            Nội dung hợp đồng A4 được hệ thống kết xuất từ dữ liệu đặt chỗ hiện tại để xem, in hoặc lưu PDF qua trình duyệt
            {contractStatus === 'Accepted'
              ? ` (Trạng thái: Đã chấp nhận${contractDocumentReference ? ` · Mã hồ sơ: ${contractDocumentReference}` : ''}).`
              : ' (Đây chưa phải bản lưu trữ chữ ký bất biến; trạng thái chấp nhận hợp đồng được ghi nhận riêng trên hệ thống).'}
          </p>
        </Notice>
        {printError && <Notice title="Chưa mở được hộp thoại in" tone="warning">{printError}</Notice>}
        {current.loading && <p role="status">Đang tải nội dung hợp đồng chính thức…</p>}
        {current.error && (
          <Notice title="Không tải được hợp đồng" tone="error">
            <p>{current.error}</p>
          </Notice>
        )}
        {current.html && (
          <iframe
            ref={iframeRef}
            title={bookingReference ? `Hợp đồng đặt chỗ ${bookingReference}` : 'Hợp đồng đặt chỗ'}
            sandbox={CONTRACT_IFRAME_SANDBOX}
            srcDoc={current.html}
            style={{
              width: '100%',
              minHeight: '62vh',
              border: '1px solid var(--border-default, #cbd5e1)',
              borderRadius: '8px',
              background: '#ffffff',
            }}
          />
        )}
      </div>
    </Modal>
  )
}
