import { useRef, useState } from 'react'
import { ApiError, apiRequest, getApiAccessToken, getApiBaseUrl } from '@/shared/api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Modal, Notice } from '@/shared/ui'
import styles from './Employees.module.css'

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
  CREATED: { label: 'Đã nhập', tone: 'success' },
  INVALID: { label: 'Lỗi dữ liệu', tone: 'error' },
  FAILED: { label: 'Thất bại', tone: 'error' },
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
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [batch, setBatch] = useState<ImportBatch | null>(null)
  const [busy, setBusy] = useState<'template' | 'upload' | 'confirm' | 'check' | 'result' | null>(null)
  const [error, setError] = useState('')
  const [confirmUncertain, setConfirmUncertain] = useState(false)

  const totalRows = batch ? (typeof batch.totalRows === 'number' ? batch.totalRows : batch.rows.length) : 0
  const validCount = batch?.rows.filter(r => r.result === 'PENDING' || r.result === 'CREATED').length ?? 0
  const invalidCount = batch?.rows.filter(r => r.result === 'INVALID' || r.result === 'FAILED').length ?? 0
  const createdCount = batch?.rows.filter(r => r.result === 'CREATED').length ?? 0
  const pendingCount = batch?.rows.filter(r => r.result === 'PENDING').length ?? 0

  const stageStatus: { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' | 'error' } =
    busy === 'upload'
      ? { label: 'Đang kiểm tra', tone: 'info' }
      : busy === 'confirm'
        ? { label: 'Đang xác nhận', tone: 'info' }
        : busy === 'check'
          ? { label: 'Đang đối chiếu trạng thái', tone: 'info' }
          : confirmUncertain
            ? { label: 'Cần kiểm tra lại trạng thái', tone: 'warning' }
            : error && !batch
              ? { label: 'Có lỗi', tone: 'error' }
              : !batch
                ? { label: 'Chưa tải file', tone: 'neutral' }
                : batch.status === 'CONFIRMED'
                  ? invalidCount > 0
                    ? { label: 'Hoàn tất có dòng lỗi', tone: 'warning' }
                    : { label: 'Hoàn tất', tone: 'success' }
                  : pendingCount === 0
                    ? { label: 'Có lỗi', tone: 'error' }
                    : { label: 'Đã kiểm tra', tone: 'info' }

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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể kiểm tra tệp Excel.')
    } finally {
      setBusy(null)
    }
  }

  async function handleConfirm() {
    if (!batch || pendingCount === 0 || confirmUncertain) return
    setBusy('confirm')
    setError('')
    try {
      const confirmed = await apiRequest<ImportBatch>(`/employees/imports/${encodeURIComponent(batch.batchId)}/confirm`, {
        method: 'POST',
      })
      setBatch(confirmed)
      setConfirmUncertain(false)
      const created = confirmed.rows.filter(r => r.result === 'CREATED').length
      if (created > 0) onImported(created)
    } catch (err) {
      if (mutationOutcomeUnknown(err)) {
        setConfirmUncertain(true)
        setError('Kết nối bị gián đoạn khi xác nhận nhập. Hãy kiểm tra lại trạng thái lô nhập thay vì tạo lô mới để tránh nhập trùng.')
      } else {
        setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Chưa thể nhập danh sách nhân sự.')
      }
    } finally {
      setBusy(null)
    }
  }

  async function handleCheckBatchStatus() {
    if (!batch) return
    setBusy('check')
    setError('')
    try {
      const latest = await apiRequest<ImportBatch>(`/employees/imports/${encodeURIComponent(batch.batchId)}`)
      setBatch(latest)
      setConfirmUncertain(false)
      if (latest.status === 'CONFIRMED') {
        const created = latest.rows.filter(r => r.result === 'CREATED').length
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

  return (
    <Modal
      wide
      title="Nhập danh sách nhân viên từ Excel"
      busy={busy !== null}
      protectChanges={Boolean(batch && batch.status !== 'CONFIRMED')}
      onClose={() => { if (!busy) onClose() }}
      footer={
        <>
          <Button tone="secondary" data-overlay-dismiss disabled={busy !== null} onClick={onClose}>
            Đóng
          </Button>
          {confirmUncertain && batch ? (
            <Button busy={busy === 'check'} disabled={busy !== null} onClick={() => void handleCheckBatchStatus()}>
              Kiểm tra lại trạng thái lô nhập
            </Button>
          ) : batch && batch.status === 'CONFIRMED' ? (
            <Button tone="secondary" busy={busy === 'result'} disabled={busy !== null} onClick={() => void handleDownloadResult()}>
              Tải kết quả (.xlsx)
            </Button>
          ) : batch && pendingCount > 0 ? (
            <Button busy={busy === 'confirm'} disabled={busy !== null} onClick={() => void handleConfirm()}>
              Xác nhận nhập {pendingCount} dòng hợp lệ
            </Button>
          ) : null}
        </>
      }
    >
      <div className={styles.importBody}>
        <div className={styles.importStatusRow}>
          <span className={styles.importStatusLabel}>
            {selectedFile ? `Tệp đã chọn: ${selectedFile.name}` : 'Chưa chọn tệp Excel'}
          </span>
          <Badge label={stageStatus.label} tone={stageStatus.tone} />
        </div>

        {error && (
          <Notice title={confirmUncertain ? 'Cần đối chiếu trạng thái lô nhập' : 'Chưa thể xử lý tệp Excel'} tone={confirmUncertain ? 'warning' : 'error'}>
            {error}
          </Notice>
        )}

        <div className={styles.importStepCard}>
          <div>
            <strong>1. Tải Excel mẫu (.xlsx)</strong>
            <div className={styles.importStepHint}>
              Tệp mẫu chỉ gồm các vai trò được phép tạo (dung lượng tối đa 2 MB).
            </div>
          </div>
          <Button tone="secondary" size="compact" autoWidth busy={busy === 'template'} disabled={busy !== null} onClick={() => void handleDownloadTemplate()}>
            Tải file mẫu
          </Button>
        </div>

        <div className={styles.importStepBox}>
          <strong>2. Chọn tệp và kiểm tra dữ liệu</strong>
          <div className={styles.importUploadRow}>
            <input
              ref={fileInputRef}
              aria-label="Chọn tệp Excel nhân viên"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={busy !== null || confirmUncertain}
              onChange={event => {
                setSelectedFile(event.target.files?.[0] ?? null)
                setBatch(null)
                setError('')
                setConfirmUncertain(false)
              }}
            />
            <Button
              tone="secondary"
              size="compact"
              autoWidth
              busy={busy === 'upload'}
              disabled={!selectedFile || busy !== null || confirmUncertain}
              onClick={() => void handleUpload()}
            >
              Kiểm tra dữ liệu
            </Button>
          </div>
        </div>

        {batch && (
          <div className={styles.importPreview}>
            <div className={styles.importCounters}>
              <Badge label={`Tổng số dòng: ${totalRows}`} tone="neutral" />
              <Badge label={`Hợp lệ: ${validCount}`} tone="info" />
              {invalidCount > 0 && <Badge label={`Có lỗi: ${invalidCount}`} tone="error" />}
              {batch.status === 'CONFIRMED' && (
                <Badge label={`Đã nhập: ${createdCount}`} tone={createdCount > 0 ? 'success' : 'neutral'} />
              )}
            </div>

            {batch.status === 'CONFIRMED' && (
              <Notice
                title={invalidCount > 0 ? 'Hoàn tất nhập một phần' : 'Đã hoàn tất nhập nhân viên'}
                tone={invalidCount > 0 ? 'warning' : 'success'}
              >
                Đã nhập thành công <strong>{createdCount}</strong> hồ sơ nhân viên
                {invalidCount > 0 ? `, ${invalidCount} dòng có lỗi không được nhập.` : '.'}
              </Notice>
            )}

            {batch.status !== 'CONFIRMED' && pendingCount === 0 && (
              <Notice title="Chưa có dòng hợp lệ để xác nhận nhập" tone="warning">
                Kiểm tra lại lý do lỗi từng dòng bên dưới, chỉnh sửa tệp Excel rồi tải lên kiểm tra lại.
              </Notice>
            )}

            {batch.rows.length > 0 && (
              <DataTable label="Kết quả kiểm tra dữ liệu nhập Excel" headers={['Dòng', 'Mã nhân viên', 'Trạng thái', 'Chi tiết']}>
                {batch.rows.map(row => {
                  const meta = rowResultMeta[row.result] ?? { label: row.result, tone: 'neutral' as const }
                  return (
                    <tr key={row.rowNumber}>
                      <td>{row.rowNumber}</td>
                      <td>{row.employeeCode || '—'}</td>
                      <td><Badge label={meta.label} tone={meta.tone} /></td>
                      <td>{row.error || (row.result === 'CREATED' ? 'Đã tạo hồ sơ nhân viên' : 'Hợp lệ, sẵn sàng nhập')}</td>
                    </tr>
                  )
                })}
              </DataTable>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
