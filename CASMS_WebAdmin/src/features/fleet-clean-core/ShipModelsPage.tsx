import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  EntityIdentity,
  Field,
  ListFilters,
  ListFooter,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  FLEET_AREA_TYPE_LABELS,
  importModelVersionBundle,
  importShipModelBundle,
  listModelVersions,
  listShipModels,
  type FleetModel,
  type FleetModelVersion,
  type FleetPage,
} from './fleet-api'
import styles from './FleetWorkspace.module.css'

export type ModelViewerRenderer = (props: {
  modelId: string
  versionId: string
  selectedNode: string
  onPick: (node: string) => void
  selectionLabel?: string
  selectionContext?: string
}) => ReactNode

export function ShipModelsPage({
  canImport = false,
  renderViewer,
}: {
  canImport?: boolean
  renderViewer?: ModelViewerRenderer
}) {
  const [draftQuery, setDraftQuery] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const [page, setPage] = useState(0)
  const [reloadTick, setReloadTick] = useState(0)

  const listKey = `${appliedQuery}|${page}|${reloadTick}`
  const [modelsPage, setModelsPage] = useState<FleetPage<FleetModel> | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [listError, setListError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null)

  const [selectedModel, setSelectedModel] = useState<FleetModel | null>(null)
  const [versions, setVersions] = useState<readonly FleetModelVersion[]>([])
  const [selectedVersion, setSelectedVersion] = useState<FleetModelVersion | null>(null)
  const [selectedNode, setSelectedNode] = useState('')
  const [versionsError, setVersionsError] = useState<string | null>(null)

  // Import modals
  const [importModal, setImportModal] = useState<'new-model' | 'new-version' | null>(null)
  const [importCode, setImportCode] = useState('')
  const [importName, setImportName] = useState('')
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)

  const loading = settledKey !== listKey

  useEffect(() => {
    const controller = new AbortController()
    listShipModels({ q: appliedQuery, page, size: 20, signal: controller.signal })
      .then(result => {
        if (!controller.signal.aborted) {
          setModelsPage(result)
          setListError(null)
          setSettledKey(listKey)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setListError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải thư viện mô hình tàu.')
        setSettledKey(listKey)
      })
    return () => controller.abort()
  }, [appliedQuery, page, listKey])

  useEffect(() => {
    if (!selectedModel) return
    const controller = new AbortController()
    listModelVersions({ modelId: selectedModel.id, page: 0, size: 20, signal: controller.signal })
      .then(res => {
        if (!controller.signal.aborted) {
          setVersions(res.items)
          setSelectedVersion(prev =>
            prev && res.items.some(v => v.id === prev.id) ? prev : res.items[0] ?? selectedModel.version ?? null,
          )
          setVersionsError(null)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setVersionsError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách phiên bản mô hình.')
      })
    return () => controller.abort()
  }, [selectedModel, reloadTick])

  function openNewModelModal() {
    setImportCode('')
    setImportName('')
    setImportFile(null)
    setImportError(null)
    setImportModal('new-model')
  }

  function openNewVersionModal() {
    setImportFile(null)
    setImportError(null)
    setImportModal('new-version')
  }

  async function handleImportSubmit(event: FormEvent) {
    event.preventDefault()
    if (importing) return
    if (!importFile) {
      setImportError('Vui lòng chọn tệp nén gói mô hình (.zip).')
      return
    }
    if (importFile.size > 64 * 1024 * 1024) {
      setImportError('Dung lượng gói mô hình vượt quá giới hạn tối đa 64 MB.')
      return
    }
    if (importModal === 'new-model' && (!importCode.trim() || !importName.trim())) {
      setImportError('Vui lòng nhập đầy đủ mã mô hình và tên mô hình.')
      return
    }

    setImporting(true)
    setImportError(null)
    try {
      if (importModal === 'new-model') {
        const created = await importShipModelBundle({
          code: importCode,
          name: importName,
          file: importFile,
        })
        setSelectedModel(created)
        setSelectedVersion(created.version)
        setFeedback({
          title: 'Đã nhập mô hình tàu mới',
          message: `Mô hình ${created.name} (${created.code}) đã được xác minh và lưu vào thư viện.`,
        })
      } else if (importModal === 'new-version' && selectedModel) {
        const version = await importModelVersionBundle({
          modelId: selectedModel.id,
          file: importFile,
        })
        setSelectedVersion(version)
        setFeedback({
          title: 'Đã nhập phiên bản mô hình mới',
          message: `Phiên bản v${version.version} của mô hình ${selectedModel.name} đã được thêm vào thư viện.`,
        })
      }
      setImportModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setImportError(
        err instanceof CleanCoreApiError
          ? err.message
          : 'Không thể nhập gói mô hình. Nếu mất kết nối, hãy tải lại danh sách để kiểm tra trước khi thử lại.',
      )
    } finally {
      setImporting(false)
    }
  }

  const activeManifest = selectedVersion?.manifest ?? null
  const total = modelsPage?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / 20))

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Mô hình tàu"
        description="Quản lý thư viện mô hình tàu đã xác minh, phiên bản cấu trúc boong/khu vực và xem trực quan 3D."
        actions={
          canImport ? (
            <Button type="button" tone="primary" autoWidth onClick={openNewModelModal}>
              Nhập mô hình
            </Button>
          ) : undefined
        }
      />

      {feedback && (
        <Notice tone="success" title={feedback.title}>
          {feedback.message}
        </Notice>
      )}

      <Panel title="Thư viện mô hình tàu">
        <ListFilters
          label="Tìm kiếm mô hình tàu"
          onSubmit={e => {
            e.preventDefault()
            setPage(0)
            setAppliedQuery(draftQuery)
          }}
          actions={
            <>
              <Button type="submit" tone="secondary" autoWidth>
                Tìm kiếm
              </Button>
              {appliedQuery && (
                <Button
                  type="button"
                  tone="text"
                  autoWidth
                  onClick={() => {
                    setDraftQuery('')
                    setAppliedQuery('')
                    setPage(0)
                  }}
                >
                  Đặt lại
                </Button>
              )}
            </>
          }
        >
          <Field htmlFor="fleet-model-search" label="Tìm theo tên hoặc mã mô hình">
            <input
              id="fleet-model-search"
              type="search"
              placeholder="Nhập tên hoặc mã mô hình…"
              value={draftQuery}
              onChange={e => setDraftQuery(e.target.value)}
            />
          </Field>
        </ListFilters>

        {listError && (
          <div style={{ marginTop: '12px' }}>
            <Notice tone="error" title="Không thể tải danh sách mô hình">
              <p style={{ margin: '0 0 8px' }}>{listError}</p>
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                Thử lại
              </Button>
            </Notice>
          </div>
        )}

        {loading && !modelsPage && <Loading label="Đang tải thư viện mô hình tàu…" />}

        {!loading && !listError && modelsPage && modelsPage.items.length === 0 && (
          <Empty title="Chưa có mô hình tàu nào">
            {canImport && (
              <div style={{ marginTop: '10px' }}>
                <Button type="button" tone="primary" autoWidth onClick={openNewModelModal}>
                  Nhập mô hình đầu tiên
                </Button>
              </div>
            )}
          </Empty>
        )}

        {modelsPage && modelsPage.items.length > 0 && (
          <>
            <DataTable
              label="Danh sách mô hình tàu"
              headers={['Mô hình', 'Phiên bản hiện hành', 'Sức chứa thiết kế', 'Mô hình 3D', 'Trạng thái', '']}
              numericColumns={[2]}
            >
              {modelsPage.items.map(model => {
                const isSelected = selectedModel?.id === model.id
                const cap = model.version?.manifest.capacity
                return (
                  <tr key={model.id}>
                    <td className={styles.nowrap}>
                      <EntityIdentity name={model.name} code={model.code} />
                    </td>
                    <td className={styles.nowrap}>
                      {model.version ? `Phiên bản ${model.version.version}` : 'Chưa có phiên bản'}
                    </td>
                    <td className={styles.numericCell}>
                      {cap !== null && cap !== undefined ? `${cap} khách` : 'Chưa rõ'}
                    </td>
                    <td className={styles.nowrap}>
                      <Badge
                        label={model.version?.binaryAssetAvailable ? 'Có tệp 3D' : 'Chỉ có thông số'}
                        tone={model.version?.binaryAssetAvailable ? 'success' : 'neutral'}
                      />
                    </td>
                    <td className={styles.nowrap}>
                      <Badge
                        label={model.status === 'ACTIVE' ? 'Đang hoạt động' : model.status}
                        tone={model.status === 'ACTIVE' ? 'success' : 'neutral'}
                      />
                    </td>
                    <td>
                      <div className={styles.actionRow}>
                        <Button
                          type="button"
                          tone={isSelected ? 'primary' : 'secondary'}
                          size="compact"
                          autoWidth
                          onClick={() => {
                            setSelectedModel(model)
                            setSelectedVersion(model.version)
                            setSelectedNode('')
                          }}
                        >
                          {isSelected ? 'Đang xem' : 'Xem chi tiết'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </DataTable>

            <ListFooter summary={`Hiển thị ${modelsPage.items.length} / ${total} mô hình`}>
              <div className={styles.actionRow}>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={page <= 0 || loading}
                  onClick={() => setPage(p => Math.max(0, p - 1))}
                >
                  Trang trước
                </Button>
                <span style={{ fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>
                  Trang {page + 1} / {totalPages}
                </span>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={page + 1 >= totalPages || loading}
                  onClick={() => setPage(p => p + 1)}
                >
                  Trang sau
                </Button>
              </div>
            </ListFooter>
          </>
        )}
      </Panel>

      {selectedModel && (
        <Panel
          title={`Chi tiết mô hình: ${selectedModel.name}`}
          subtitle={`Mã mô hình: ${selectedModel.code}`}
          actions={
            canImport ? (
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={openNewVersionModal}>
                Nhập phiên bản mới
              </Button>
            ) : undefined
          }
        >
          <div className={styles.stack}>
            {versionsError && (
              <Notice tone="error" title="Không thể tải lịch sử phiên bản">
                {versionsError}
              </Notice>
            )}

            {versions.length > 0 && (
              <div className={styles.tabBar} role="tablist" aria-label="Phiên bản mô hình">
                {versions.map(v => (
                  <button
                    key={v.id}
                    type="button"
                    role="tab"
                    aria-selected={selectedVersion?.id === v.id}
                    className={`${styles.tabButton} ${selectedVersion?.id === v.id ? styles.tabButtonActive : ''}`.trim()}
                    onClick={() => {
                      setSelectedVersion(v)
                      setSelectedNode('')
                    }}
                  >
                    Phiên bản {v.version}
                  </button>
                ))}
              </div>
            )}

            {selectedVersion && activeManifest && (
              <>
                <div className={styles.metaGrid}>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Sức chứa thiết kế</span>
                    <span className={styles.metaValue}>
                      {activeManifest.capacity !== null ? `${activeManifest.capacity} khách` : 'Chưa có dữ liệu'}
                    </span>
                  </div>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Số boong</span>
                    <span className={styles.metaValue}>{activeManifest.decks.length}</span>
                  </div>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Số khu vực thiết kế</span>
                    <span className={styles.metaValue}>{activeManifest.areas.length}</span>
                  </div>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Phòng tham khảo</span>
                    <span className={styles.metaValue}>{activeManifest.cabins.length}</span>
                  </div>
                </div>

                <div className={styles.viewerSplit}>
                  <div>
                    {selectedVersion.binaryAssetAvailable && renderViewer ? (
                      renderViewer({
                        modelId: selectedModel.id,
                        versionId: selectedVersion.id,
                        selectedNode,
                        onPick: setSelectedNode,
                        selectionLabel: selectedNode || undefined,
                        selectionContext: selectedNode ? 'Đối tượng đang chọn trên mô hình' : undefined,
                      })
                    ) : (
                      <Notice tone="info" title="Chưa có mô hình 3D để hiển thị">
                        Phiên bản này hiện chỉ có thông số cấu trúc (boong, khu vực, phòng tham khảo). Bạn có thể
                        nhập gói mô hình đầy đủ để xem trực quan 3D.
                      </Notice>
                    )}
                  </div>

                  <div className={styles.stack}>
                    <strong>Cấu trúc khu vực thiết kế ({activeManifest.areas.length})</strong>
                    {activeManifest.areas.length === 0 ? (
                      <p style={{ margin: 0, color: 'var(--muted, #506777)', fontSize: '0.875rem' }}>
                        Chưa có khu vực nào được khai báo trong thông số mô hình.
                      </p>
                    ) : (
                      <ul className={styles.inspectorList}>
                        {activeManifest.areas.map(area => (
                          <li key={`${area.deckCode}-${area.code}`}>
                            <button
                              type="button"
                              className={`${styles.inspectorBtn} ${selectedNode === area.code ? styles.inspectorBtnActive : ''}`.trim()}
                              onClick={() => setSelectedNode(area.code)}
                            >
                              <span>
                                {area.name} ({area.code}) — Boong {area.deckCode}
                              </span>
                              <span>{FLEET_AREA_TYPE_LABELS[area.areaType]}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </Panel>
      )}

      {importModal && (
        <Modal
          title={importModal === 'new-model' ? 'Nhập mô hình tàu mới' : 'Nhập phiên bản mô hình mới'}
          description="Tải lên gói nén (.zip) chứa thông số thiết kế và tệp mô hình 3D chuẩn (tối đa 64 MB)."
          onClose={() => {
            if (!importing) setImportModal(null)
          }}
          busy={importing}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={importing} onClick={() => setImportModal(null)}>
                Hủy
              </Button>
              <Button type="submit" form="cc-import-model-form" tone="primary" autoWidth busy={importing}>
                {importing ? 'Đang nhập và xác minh…' : 'Tải lên và xác minh'}
              </Button>
            </div>
          }
        >
          <form id="cc-import-model-form" className={styles.formStack} onSubmit={handleImportSubmit} noValidate>
            {importError && (
              <Notice tone="error" title="Không thể nhập mô hình">
                {importError}
              </Notice>
            )}

            {importModal === 'new-model' && (
              <>
                <Field htmlFor="model-import-code" label="Mã mô hình *" hint="Ví dụ: OV-35M-V1">
                  <input
                    id="model-import-code"
                    type="text"
                    value={importCode}
                    onChange={e => setImportCode(e.target.value)}
                    disabled={importing}
                  />
                </Field>
                <Field htmlFor="model-import-name" label="Tên mô hình *">
                  <input
                    id="model-import-name"
                    type="text"
                    value={importName}
                    onChange={e => setImportName(e.target.value)}
                    disabled={importing}
                  />
                </Field>
              </>
            )}

            <Field
              htmlFor="model-import-file"
              label="Gói tệp mô hình (.zip) *"
              hint="Gói phải gồm tệp mô tả cấu trúc ở thư mục gốc và tệp mô hình 3D tương ứng."
            >
              <input
                id="model-import-file"
                type="file"
                accept=".zip,application/zip"
                onChange={e => setImportFile(e.target.files?.[0] ?? null)}
                disabled={importing}
              />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  )
}
