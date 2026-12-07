import { Button, Modal, Notice } from '@/shared/ui'
import styles from './ShipV3Review.module.css'

export type PosMoveDialogModel = {
  kind: 'move'
  terminalId: string
  terminalName: string
  terminalCode: string | null
  sourceAreaId: string
  sourceAreaName: string
  sourceDeckName: string | null
  targetAreaId: string
  targetAreaName: string
  targetDeckName: string | null
  affectedServices: { serviceId: string; name: string }[]
  serviceId?: string
  serviceName?: string
  supplyAssignmentId?: string
  revision: number
  fromServerConflict?: boolean
}

export type PosDetachDialogModel = {
  kind: 'detach'
  terminalId: string
  terminalName: string
  terminalCode: string | null
  areaId: string
  areaName: string
  deckName: string | null
  affectedServices: { serviceId: string; name: string }[]
  revision: number
}

export type PosActionDialogModel = PosMoveDialogModel | PosDetachDialogModel

function formatTerminalLabel(name: string, code: string | null) {
  return code ? `${name} (${code})` : name
}

function formatLocation(areaName: string, deckName: string | null) {
  return deckName ? `${deckName} · ${areaName}` : areaName
}

export function PosMoveConfirmDialog({
  dialog,
  currentRevision,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  dialog: PosActionDialogModel
  currentRevision: number
  busy: boolean
  error: string
  onCancel: () => void
  onConfirm: () => void
}) {
  const stale = dialog.revision !== currentRevision
  const isMove = dialog.kind === 'move'

  return (
    <Modal
      title={isMove ? 'Xác nhận di chuyển máy POS' : 'Tháo máy POS khỏi khu vực'}
      onClose={onCancel}
      busy={busy}
      footer={
        <>
          <Button tone="secondary" disabled={busy} onClick={onCancel} data-overlay-dismiss>
            Hủy
          </Button>
          <Button busy={busy} disabled={busy || stale} onClick={onConfirm}>
            {isMove ? 'Xác nhận di chuyển' : 'Xác nhận tháo máy'}
          </Button>
        </>
      }
    >
      <div className={styles.dialogStack}>
        <dl className={styles.dialogDeviceFacts}>
          <div>
            <dt>Thiết bị POS</dt>
            <dd><strong>{formatTerminalLabel(dialog.terminalName, dialog.terminalCode)}</strong></dd>
          </div>
          {isMove && dialog.serviceName && (
            <div>
              <dt>Dịch vụ đang bố trí</dt>
              <dd>{dialog.serviceName}</dd>
            </div>
          )}
        </dl>

        {isMove ? (
          <>
            <div className={styles.moveComparison} aria-label="Đối chiếu vị trí máy POS">
              <div className={styles.locationCard}>
                <span className={styles.locationLabel}>Vị trí hiện tại</span>
                <strong>{formatLocation(dialog.sourceAreaName, dialog.sourceDeckName)}</strong>
              </div>
              <div className={styles.locationCard}>
                <span className={styles.locationLabel}>Vị trí đích</span>
                <strong>{formatLocation(dialog.targetAreaName, dialog.targetDeckName)}</strong>
              </div>
            </div>

            {dialog.fromServerConflict && (
              <Notice title="Đã đối chiếu vị trí hiện tại từ máy chủ" tone="warning">
                Máy chủ ghi nhận máy POS hiện đang ở khu vực khác. Vui lòng kiểm tra kỹ vị trí hiện tại và vị trí đích trước khi xác nhận di chuyển.
              </Notice>
            )}

            <Notice title="Kiểm tra xung đột chuyến khởi hành" tone="info">
              Hệ thống sẽ kiểm tra xung đột với các chuyến khởi hành khác trước khi thay đổi vị trí thiết bị.
            </Notice>
          </>
        ) : (
          <>
            <dl className={styles.dialogDeviceFacts}>
              <div>
                <dt>Khu vực hiện tại</dt>
                <dd><strong>{formatLocation(dialog.areaName, dialog.deckName)}</strong></dd>
              </div>
            </dl>
            <Notice title="Lưu ý khi tháo máy POS" tone="info">
              Thao tác này chỉ gỡ liên kết vị trí của máy POS, không xóa thiết bị.
            </Notice>
          </>
        )}

        {dialog.affectedServices.length > 0 && (
          <Notice
            title={isMove ? 'Dịch vụ tại vị trí cũ có thể cần rà soát lại' : 'Dịch vụ đang dùng máy POS này có thể cần rà soát lại'}
            tone="warning"
          >
            <ul className={styles.placementList}>
              {dialog.affectedServices.map(svc => (
                <li key={svc.serviceId}>{svc.name}</li>
              ))}
            </ul>
          </Notice>
        )}

        {stale && (
          <Notice title="Phiên bản phương án đã thay đổi" tone="warning">
            Vui lòng đóng hộp thoại, kiểm tra dữ liệu mới nhất rồi thực hiện xác nhận lại.
          </Notice>
        )}

        {error && (
          <Notice title="Không thể hoàn tất thao tác" tone="warning" role="alert">
            {error}
          </Notice>
        )}
      </div>
    </Modal>
  )
}
