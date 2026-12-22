import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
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
  createPort,
  createPortDestination,
  listPortDestinations,
  listPorts,
  type FleetDestination,
  type FleetPage,
  type FleetPort,
} from './fleet-api'
import styles from './FleetWorkspace.module.css'

function formatPortCountry(code: string): string {
  const normalized = code.trim().toUpperCase()
  if (normalized === 'VN') return 'Việt Nam'
  return code || '—'
}

export function PortsPage({ canManage = false }: { canManage?: boolean }) {
  const PAGE_SIZE = 20
  const [draftQuery, setDraftQuery] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const [page, setPage] = useState(0)
  const [reloadTick, setReloadTick] = useState(0)
  const listKey = `${appliedQuery}|${page}|${reloadTick}`

  const [portsPage, setPortsPage] = useState<FleetPage<FleetPort> | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [selectedPort, setSelectedPort] = useState<FleetPort | null>(null)
  const [destinations, setDestinations] = useState<readonly FleetDestination[]>([])
  const [destPortId, setDestPortId] = useState<string | null>(null)
  const [destError, setDestError] = useState<string | null>(null)
  const destSeqRef = useRef(0)

  const [modal, setModal] = useState<'port' | 'destination' | null>(null)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [countryOrDetails, setCountryOrDetails] = useState('VN')
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const loading = settledKey !== listKey
  const destLoading = Boolean(selectedPort && destPortId !== selectedPort.id && !destError)

  useEffect(() => {
    const controller = new AbortController()
    listPorts({ q: appliedQuery, page, size: PAGE_SIZE, signal: controller.signal })
      .then(res => {
        if (!controller.signal.aborted) {
          setPortsPage(res)
          setError(null)
          setSettledKey(listKey)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh mục cảng.')
        setSettledKey(listKey)
      })
    return () => controller.abort()
  }, [appliedQuery, page, listKey])

  useEffect(() => {
    if (!selectedPort) return
    const currentPortId = selectedPort.id
    const seq = ++destSeqRef.current
    const controller = new AbortController()
    listPortDestinations({ portId: currentPortId, signal: controller.signal })
      .then(res => {
        if (controller.signal.aborted || seq !== destSeqRef.current) return
        setDestinations(res.items)
        setDestPortId(currentPortId)
        setDestError(null)
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== destSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setDestinations([])
        setDestPortId(currentPortId)
        setDestError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách điểm đến.')
      })
    return () => controller.abort()
  }, [selectedPort, reloadTick])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    if (!code.trim() || !name.trim()) {
      setFormError('Vui lòng nhập đầy đủ mã và tên.')
      return
    }
    setSaving(true)
    setFormError(null)
    try {
      if (modal === 'port') {
        const created = await createPort({ code, name, countryCode: countryOrDetails || 'VN' })
        setSelectedPort(created)
        setFeedback(`Đã tạo cảng ${created.name} (${created.code}).`)
      } else if (modal === 'destination' && selectedPort) {
        const created = await createPortDestination({
          portId: selectedPort.id,
          code,
          name,
          details: countryOrDetails,
        })
        setFeedback(`Đã thêm điểm đến ${created.name} cho cảng ${selectedPort.name}.`)
      }
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setFormError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu dữ liệu.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Cảng và điểm đến"
        description="Quản lý danh mục cảng dừng và điểm đến bờ phục vụ khai báo địa điểm hoạt động của đối tác cung ứng."
        actions={
          canManage ? (
            <Button
              type="button"
              tone="primary"
              autoWidth
              onClick={() => {
                setCode('')
                setName('')
                setCountryOrDetails('VN')
                setFormError(null)
                setModal('port')
              }}
            >
              Thêm cảng mới
            </Button>
          ) : undefined
        }
      />

      {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}

      <div className={styles.splitGrid}>
        <Panel title={`Danh mục cảng${portsPage ? ` (${portsPage.total})` : ''}`}>
          <ListFilters
            label="Tìm cảng"
            onSubmit={e => {
              e.preventDefault()
              setAppliedQuery(draftQuery.trim())
              setPage(0)
            }}
            actions={
              <div className={styles.actionRow}>
                <Button type="submit" tone="secondary" autoWidth>
                  Tìm kiếm
                </Button>
                {(draftQuery || appliedQuery || page > 0) && (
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
              </div>
            }
          >
            <Field htmlFor="ports-search" label="Tìm theo tên hoặc mã cảng">
              <input
                id="ports-search"
                type="search"
                placeholder="Nhập tên hoặc mã cảng…"
                value={draftQuery}
                onChange={e => setDraftQuery(e.target.value)}
              />
            </Field>
          </ListFilters>

          {error && <Notice tone="error" title="Không thể tải danh mục cảng">{error}</Notice>}
          {loading && !portsPage && <Loading label="Đang tải danh mục cảng…" />}
          {!loading && !error && portsPage && portsPage.items.length === 0 && <Empty title="Chưa có cảng nào" />}

          {portsPage && portsPage.items.length > 0 && (() => {
            const totalPages = Math.max(1, Math.ceil(portsPage.total / PAGE_SIZE))
            const startIdx = page * PAGE_SIZE + 1
            const endIdx = Math.min(page * PAGE_SIZE + portsPage.items.length, portsPage.total)
            return (
              <>
                <DataTable label="Danh mục cảng" headers={['Cảng', 'Quốc gia', '']}>
                  {portsPage.items.map(port => (
                    <tr key={port.id}>
                      <td className={styles.nowrap}>
                        <EntityIdentity name={port.name} code={port.code} />
                      </td>
                      <td className={styles.nowrap}>{formatPortCountry(port.countryCode)}</td>
                      <td>
                        <div className={styles.actionRow}>
                          <Button
                            type="button"
                            tone={selectedPort?.id === port.id ? 'primary' : 'secondary'}
                            size="compact"
                            autoWidth
                            onClick={() => {
                              if (selectedPort?.id !== port.id) {
                                setDestinations([])
                                setDestPortId(null)
                                setDestError(null)
                                setSelectedPort(port)
                              }
                            }}
                          >
                            {selectedPort?.id === port.id ? 'Đang xem' : 'Điểm đến'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </DataTable>
                <ListFooter summary={<>Hiển thị {startIdx}–{endIdx} / {portsPage.total} cảng</>}>
                  <Button type="button" tone="secondary" size="compact" autoWidth disabled={page === 0 || loading} onClick={() => setPage(p => Math.max(0, p - 1))}>Trang trước</Button>
                  <span>Trang {page + 1} / {totalPages}</span>
                  <Button type="button" tone="secondary" size="compact" autoWidth disabled={page + 1 >= totalPages || loading} onClick={() => setPage(p => p + 1)}>Trang sau</Button>
                </ListFooter>
              </>
            )
          })()}
        </Panel>

        <Panel
          title={selectedPort ? `Điểm đến thuộc ${selectedPort.name} (${selectedPort.code})` : 'Điểm đến bờ'}
          actions={
            canManage && selectedPort ? (
              <Button
                type="button"
                tone="secondary"
                size="compact"
                autoWidth
                onClick={() => {
                  setCode('')
                  setName('')
                  setCountryOrDetails('')
                  setFormError(null)
                  setModal('destination')
                }}
              >
                Thêm điểm đến
              </Button>
            ) : undefined
          }
        >
          {!selectedPort ? (
            <Empty title="Chọn một cảng để xem danh sách điểm đến bờ" />
          ) : destError ? (
            <Notice tone="error" title="Không thể tải điểm đến">{destError}</Notice>
          ) : destLoading ? (
            <Loading label={`Đang tải điểm đến thuộc ${selectedPort.name}…`} />
          ) : destinations.length === 0 ? (
            <Empty title="Cảng này chưa có điểm đến bờ nào" />
          ) : (
            <DataTable label="Điểm đến bờ" headers={['Điểm đến', 'Mô tả']}>
              {destinations.map(dest => (
                <tr key={dest.id}>
                  <td className={styles.nowrap}>
                    <EntityIdentity name={dest.name} code={dest.code} />
                  </td>
                  <td>{dest.details ?? '—'}</td>
                </tr>
              ))}
            </DataTable>
          )}
        </Panel>
      </div>

      {modal && (
        <Modal
          title={modal === 'port' ? 'Thêm cảng mới' : `Thêm điểm đến cho ${selectedPort?.name ?? ''}`}
          onClose={() => { if (!saving) setModal(null) }}
          busy={saving}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={saving} onClick={() => setModal(null)}>
                Hủy
              </Button>
              <Button type="submit" form="cc-port-form" tone="primary" autoWidth busy={saving}>
                {saving ? 'Đang lưu…' : 'Lưu'}
              </Button>
            </div>
          }
        >
          <form id="cc-port-form" className={styles.formStack} onSubmit={handleSubmit} noValidate>
            {formError && <Notice tone="error" title="Không thể lưu">{formError}</Notice>}
            <Field htmlFor="port-code" label="Mã *">
              <input id="port-code" type="text" value={code} onChange={e => setCode(e.target.value)} disabled={saving} />
            </Field>
            <Field htmlFor="port-name" label="Tên *">
              <input id="port-name" type="text" value={name} onChange={e => setName(e.target.value)} disabled={saving} />
            </Field>
            {modal === 'port' ? (
              <Field htmlFor="port-country" label="Quốc gia *">
                <select id="port-country" value={countryOrDetails} onChange={e => setCountryOrDetails(e.target.value)} disabled={saving}>
                  <option value="VN">Việt Nam</option>
                </select>
              </Field>
            ) : (
              <Field htmlFor="dest-details" label="Mô tả chi tiết">
                <input id="dest-details" type="text" value={countryOrDetails} onChange={e => setCountryOrDetails(e.target.value)} disabled={saving} />
              </Field>
            )}
          </form>
        </Modal>
      )}
    </div>
  )
}
