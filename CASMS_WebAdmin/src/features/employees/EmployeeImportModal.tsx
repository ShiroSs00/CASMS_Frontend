import { useRef, useState, type DragEvent } from 'react'
import { ApiError, apiRequest, getApiAccessToken, getApiBaseUrl } from '@/shared/api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Modal, Notice } from '@/shared/ui'
import { HrPagination } from '@/shared/ui/HrPagination'
import styles from './Employees.module.css'

const IMPORT_PAGE_SIZE_OPTIONS = [20, 50] as const

type ImportRowResult = {
  rowNumber: number
  employeeCode: string | null
  result: string
  error: string | null
  employeeId: string | null
}

type ImportBatch = {
  batchId: string
  status: 'PREVIEW' | 'CONFIRMED' | string
  totalRows?: number
  rows: ImportRowResult[]
}

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024

const rowResultMeta: Record<string, { label: string; tone: 'success' | 'warning' | 'error' | 'info' | 'neutral' }> = {
  PENDING: { label: 'Hợp lệ', tone: 'info' },
  CREATED: { label: 'Đã tạo', tone: 'success' },
  INVALID: { label: 'Lỗi dữ liệu', tone: 'error' },
  FAILED: { label: 'Thất bại', tone: 'error' },
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

async function downloadBinary(path: string, fallbackName: string) {
  const token = getApiAccessToken()
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    method: 'GET',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!response.ok) {
    throw new Error(`Không thể tải tệp (HTTP ${response.status}).`)
  }
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fallbackName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function EmployeeImportModal({
  onClose,
  onImported,
}: {
  onClose: () => void
  onImported: (createdCount: number) => void
}) {
  const confirmLock = useRef(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [batch, setBatch] = useState<ImportBatch | null>(null)
  const [onlyErrorRows, setOnlyErrorRows] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(20)
  const [busy, setBusy] = useState<'template' | 'upload' | 'confirm' | 'check' | 'result' | null>(null)
  const [error, setError] = useState('')
  const [confirmUncertain, setConfirmUncertain] = useState(false)

  const currentStep: 1 | 2 | 3 = !batch ? 1 : batch.status === 'CONFIRMED' ? 3 : 2

  const totalRows = batch ? (typeof batch.totalRows === 'number' ? batch.totalRows : batch.rows.length) : 0
  const validCount = batch?.rows.filter(r => r.result === 'PENDING' || r.result === 'CREATED').length ?? 0
  const invalidCount = batch?.rows.filter(r => r.result === 'INVALID' || r.result === 'FAILED').length ?? 0
  const createdCount = batch?.rows.filter(r => r.result === 'CREATED').length ?? 0
  const pendingCount = batch?.rows.filter(r => r.result === 'PENDING').length ?? 0

  const visibleRows = batch
    ? onlyErrorRows
      ? batch.rows.filter(r => r.result === 'INVALID' || r.result === 'FAILED')
      : batch.rows
    : []
  const totalPages = Math.max(1, Math.ceil(visibleRows.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedRows = visibleRows.slice((safePage - 1) * pageSize, safePage * pageSize)

  function acceptFile(file: File | null) {
    setError('')
    setConfirmUncertain(false)
    setBatch(null)
    setOnlyErrorRows(false)
    if (!file) {
      setSelectedFile(null)
      return
    }
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setError('Chỉ hỗ trợ định dạng tệp Excel (.xlsx).')
      setSelectedFile(null)
      return
    }
    if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
      setError('Tệp Excel phải có dữ liệu và không vượt quá 2 MB.')
      setSelectedFile(null)
      return
    }
    setSelectedFile(file)
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragActive(false)
    if (busy !== null || confirmUncertain) return
    const dropped = event.dataTransfer.files?.[0] ?? null
    acceptFile(dropped)
  }

  async function handleDownloadTemplate() {
    setBusy('template')
    setError('')
    try {
      await downloadBinary('/employees/imports/template', 'CASMS_Employee_Import_Template.xlsx')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa tải được file mẫu Excel.')
    } finally {
      setBusy(null)
    }
  }

  async function handleUpload() {
    if (!selectedFile) {
      setError('Vui lòng chọn tệp Excel (.xlsx) trước khi kiểm tra.')
      return
    }
    if (selectedFile.size === 0 || selectedFile.size > MAX_UPLOAD_BYTES) {
      setError('Tệp Excel phải có dữ liệu và không vượt quá 2 MB.')
      return
    }
    setBusy('upload')
    setError('')
    setConfirmUncertain(false)
    try {
      const formData = new FormData()
      formData.append('file', selectedFile)
      const token = getApiAccessToken()
      const response = await fetch(`${getApiBaseUrl()}/employees/imports`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok || !payload?.success || !payload?.data) {
        throw new Error(payload?.message || payload?.error || `Không thể đọc tệp Excel (HTTP ${response.status}).`)
      }
      setBatch(payload.data as ImportBatch)
      setOnlyErrorRows(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể kiểm tra tệp Excel.')
    } finally {
      setBusy(null)
    }
  }

  async function handleConfirm() {
    if (!batch || pendingCount === 0 || confirmUncertain || confirmLock.current) return
    confirmLock.current = true
    setBusy('confirm')
    setError('')
    try {
      const confirmed = await apiRequest<ImportBatch>(`/employees/imports/${encodeURIComponent(batch.batchId)}/confirm`, {
        method: 'POST',
      })
      if (confirmed?.batchId !== batch.batchId || confirmed.status !== 'CONFIRMED' || !Array.isArray(confirmed.rows)) {
        throw new ApiError('Chưa đối chiếu được kết quả nhập.', 502)
      }
      const latest = await apiRequest<ImportBatch>(`/employees/imports/${encodeURIComponent(batch.batchId)}`)
        .catch(() => { throw new ApiError('Chưa đọc lại được kết quả nhập.', 502) })
      if (latest?.batchId !== batch.batchId || latest.status !== 'CONFIRMED' || !Array.isArray(latest.rows)) {
        throw new ApiError('Chưa xác minh được trạng thái lô nhập.', 502)
      }
      setBatch(latest)
      setConfirmUncertain(false)
      const created = latest.rows.filter(r => r.result === 'CREATED' && r.employeeId).length
      if (created > 0) onImported(created)
    } catch (err) {
      if (mutationOutcomeUnknown(err)) {
        setConfirmUncertain(true)
        setError('Kết nối bị gián đoạn khi xác nhận nhập. Hãy kiểm tra lại trạng thái lô nhập thay vì tạo lô mới để tránh nhập trùng.')
      } else {
        setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Chưa thể nhập danh sách nhân viên.')
      }
    } finally {
      confirmLock.current = false
      setBusy(null)
    }
  }

  async function handleCheckBatchStatus() {
    if (!batch) return
    setBusy('check')
    setError('')
    try {
      const latest = await apiRequest<ImportBatch>(`/employees/imports/${encodeURIComponent(batch.batchId)}`)
      if (latest?.batchId !== batch.batchId || !Array.isArray(latest.rows)) throw new ApiError('Lô nhập trả về không khớp.', 502)
      setBatch(latest)
      setConfirmUncertain(latest.status !== 'CONFIRMED')
      if (latest.status === 'CONFIRMED') {
        const created = latest.rows.filter(r => r.result === 'CREATED' && r.employeeId).length
        if (created > 0) onImported(created)
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Chưa thể kiểm tra trạng thái lô nhập.')
    } finally {
      setBusy(null)
    }
  }

  async function handleDownloadResult() {
    if (!batch) return
    setBusy('result')
    setError('')
    try {
      await downloadBinary(
        `/employees/imports/${encodeURIComponent(batch.batchId)}/result`,
        'CASMS_Employee_Import_Result.xlsx',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa tải được tệp kết quả.')
    } finally {
      setBusy(null)
    }
  }

  const steps = [
    { num: 1 as const, label: '1. Chọn tệp' },
    { num: 2 as const, label: '2. Kiểm tra dữ liệu' },
    { num: 3 as const, label: '3. Kết quả' },
  ]

  return (
    <Modal
      wide
      title="Nhập danh sách nhân viên từ Excel"
      busy={busy !== null}
      protectChanges={Boolean(batch && batch.status !== 'CONFIRMED')}
      onClose={() => { if (!busy) onClose() }}
      footer={
        <>
          {currentStep === 2 && !confirmUncertain && (
            <Button
              tone="secondary"
              disabled={busy !== null}
              onClick={() => {
                setBatch(null)
                setError('')
                setOnlyErrorRows(false)
              }}
            >
              Chọn tệp khác
            </Button>
          )}
          <Button tone="secondary" data-overlay-dismiss disabled={busy !== null} onClick={onClose}>
            {currentStep === 3 ? 'Hoàn tất' : 'Đóng'}
          </Button>
          {confirmUncertain && batch ? (
            <Button busy={busy === 'check'} disabled={busy !== null} onClick={() => void handleCheckBatchStatus()}>
              Kiểm tra lại trạng thái lô nhập
            </Button>
          ) : currentStep === 1 ? (
            <Button
              busy={busy === 'upload'}
              disabled={!selectedFile || busy !== null}
              onClick={() => void handleUpload()}
            >
              {busy === 'upload' ? 'Đang kiểm tra…' : 'Kiểm tra dữ liệu'}
            </Button>
          ) : currentStep === 2 && pendingCount > 0 ? (
            <Button busy={busy === 'confirm'} disabled={busy !== null} onClick={() => void handleConfirm()}>
              {busy === 'confirm' ? 'Đang nhập…' : `Xác nhận nhập ${pendingCount} dòng hợp lệ`}
            </Button>
          ) : currentStep === 3 && batch ? (
            <Button busy={busy === 'result'} disabled={busy !== null} onClick={() => void handleDownloadResult()}>
              Tải kết quả (.xlsx)
            </Button>
          ) : null}
        </>
      }
    >
      <div className={styles.importBody}>
        {/* 3-Step Visual Progress */}
        <ol className={styles.importStepper} aria-label="Tiến trình nhập Excel">
          {steps.map(step => {
            const done = step.num < currentStep
            const active = step.num === currentStep
            return (
              <li
                key={step.num}
                aria-current={active ? 'step' : undefined}
                className={`${styles.importStepItem} ${active ? styles.importStepActive : ''} ${done ? styles.importStepDone : ''}`}
              >
                {step.label}
              </li>
            )
          })}
        </ol>

        {error && (
          <Notice title={confirmUncertain ? 'Cần đối chiếu trạng thái lô nhập' : 'Chưa thể xử lý tệp Excel'} tone={confirmUncertain ? 'warning' : 'error'}>
            {error}
          </Notice>
        )}

        {/* Step 1: Select file */}
        {currentStep === 1 && (
          <>
            <div className={styles.importStepCard}>
              <div>
                <strong>Tải Excel mẫu (.xlsx)</strong>
                <div className={styles.importStepHint}>
                  Tệp mẫu chỉ gồm các vai trò bạn được phép tạo (tối đa 2 MB).
                </div>
              </div>
              <Button tone="secondary" size="compact" autoWidth busy={busy === 'template'} disabled={busy !== null} onClick={() => void handleDownloadTemplate()}>
                Tải file mẫu
              </Button>
            </div>

            <div
              className={`${styles.dropZone} ${dragActive ? styles.dropZoneActive : ''}`}
              onDragOver={event => {
                event.preventDefault()
                if (busy === null) setDragActive(true)
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
            >
              <input
                ref={fileInputRef}
                id="employee-import-file-input"
                type="file"
                className={styles.srOnlyInput}
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                disabled={busy !== null}
                onChange={event => {
                  acceptFile(event.target.files?.[0] ?? null)
                  event.target.value = ''
                }}
              />
              {selectedFile ? (
                <div className={styles.selectedFileRow}>
                  <div>
                    <strong className={styles.selectedFileName}>{selectedFile.name}</strong>
                    <span className={styles.importStepHint}>
                      Dung lượng: {formatFileSize(selectedFile.size)}
                    </span>
                  </div>
                  <div className={styles.selectedFileActions}>
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={busy !== null}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Đổi tệp
                    </Button>
                    <Button
                      tone="danger"
                      size="compact"
                      autoWidth
                      disabled={busy !== null}
                      onClick={() => acceptFile(null)}
                    >
                      Bỏ chọn
                    </Button>
                  </div>
                </div>
              ) : (
                <div className={styles.dropZonePrompt}>
                  <strong>Kéo thả tệp Excel (.xlsx) vào đây</strong>
                  <span className={styles.importStepHint}>Hoặc chọn tệp từ máy tính (giới hạn 2 MB)</span>
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={busy !== null}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Chọn tệp từ máy
                  </Button>
                </div>
              )}
            </div>
          </>
        )}

        {/* Step 2 & Step 3: Preview / Result */}
        {batch && (currentStep === 2 || currentStep === 3) && (
          <div className={styles.importPreview}>
            <div className={styles.importSummaryBar}>
              <div className={styles.importCounters}>
                {selectedFile && <span className={styles.importFileTag}>{selectedFile.name}</span>}
                <Badge label={`Tổng: ${totalRows} dòng`} tone="neutral" />
                {currentStep === 2 ? (
                  <Badge label={`Hợp lệ: ${validCount}`} tone="info" />
                ) : (
                  <Badge label={`Đã tạo: ${createdCount}`} tone={createdCount > 0 ? 'success' : 'neutral'} />
                )}
                {invalidCount > 0 && <Badge label={`Có lỗi: ${invalidCount}`} tone="error" />}
              </div>

              {invalidCount > 0 && batch.rows.length > 0 && (
                <div className={styles.segmentedControl} role="group" aria-label="Lọc dòng kiểm tra">
                  <button
                    type="button"
                    className={`${styles.segmentBtn} ${!onlyErrorRows ? styles.segmentBtnActive : ''}`}
                    aria-pressed={!onlyErrorRows}
                    onClick={() => {
                      setOnlyErrorRows(false)
                      setPage(1)
                    }}
                  >
                    Tất cả ({batch.rows.length})
                  </button>
                  <button
                    type="button"
                    className={`${styles.segmentBtn} ${onlyErrorRows ? styles.segmentBtnActive : ''}`}
                    aria-pressed={onlyErrorRows}
                    onClick={() => {
                      setOnlyErrorRows(true)
                      setPage(1)
                    }}
                  >
                    Chỉ dòng lỗi ({invalidCount})
                  </button>
                </div>
              )}
            </div>

            {currentStep === 3 && (
              <Notice
                title={invalidCount > 0 ? 'Hoàn tất nhập một phần' : 'Đã hoàn tất nhập nhân viên'}
                tone={invalidCount > 0 ? 'warning' : 'success'}
              >
                Đã tạo thành công <strong>{createdCount}</strong> hồ sơ nhân viên
                {invalidCount > 0 ? `, ${invalidCount} dòng không thành công.` : '.'}
              </Notice>
            )}

            {currentStep === 2 && pendingCount === 0 && (
              <Notice title="Chưa có dòng hợp lệ để xác nhận nhập" tone="warning">
                Kiểm tra lý do lỗi từng dòng bên dưới, chỉnh sửa tệp Excel rồi chọn tệp khác để kiểm tra lại.
              </Notice>
            )}

            {visibleRows.length > 0 && (
              <>
                <DataTable label="Kết quả kiểm tra dữ liệu nhập Excel" headers={['Dòng', 'Mã nhân viên', 'Trạng thái', 'Chi tiết']}>
                  {pagedRows.map(row => {
                    const meta = rowResultMeta[row.result] ?? { label: row.result, tone: 'neutral' as const }
                    return (
                      <tr key={row.rowNumber}>
                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>{row.rowNumber}</td>
                        <td>{row.employeeCode || '—'}</td>
                        <td><Badge label={meta.label} tone={meta.tone} /></td>
                        <td>{row.error || (row.result === 'CREATED' ? 'Đã tạo hồ sơ nhân viên' : 'Hợp lệ, sẵn sàng nhập')}</td>
                      </tr>
                    )
                  })}
                </DataTable>

                <HrPagination
                  page={safePage}
                  pageSize={pageSize}
                  totalItems={visibleRows.length}
                  pageSizeOptions={IMPORT_PAGE_SIZE_OPTIONS}
                  itemLabel="dòng"
                  ariaLabel="Phân trang kết quả kiểm tra Excel"
                  onPageChange={setPage}
                  onPageSizeChange={size => {
                    setPageSize(size)
                    setPage(1)
                  }}
                />
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
