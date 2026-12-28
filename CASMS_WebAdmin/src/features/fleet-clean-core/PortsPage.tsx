import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import {
  Button,
  DataTable,
  Empty,
  EntityIdentity,
  Field,
  HrPagination,
  ListFilters,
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

const PAGE_SIZE_OPTIONS = [20, 50] as const
const DEST_PAGE_SIZE = 20

function parsePageParam(raw: string | null): number {
  if (!raw || !/^\d+$/.test(raw.trim())) return 0
  const n = Number(raw.trim())
  return Number.isSafeInteger(n) && n >= 1 ? n - 1 : 0
}

function parseSizeParam(raw: string | null): number {
  if (!raw || !/^\d+$/.test(raw.trim())) return 20
  const n = Number(raw.trim())
  return (PAGE_SIZE_OPTIONS as readonly number[]).includes(n) ? n : 20
}

function formatPortCountry(code: string): string {
  const normalized = code.trim().toUpperCase()
  if (normalized === 'VN') return 'Việt Nam'
  return code || '—'
}

export function PortsPage({ canManage = false }: { canManage?: boolean }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const appliedQuery = (searchParams.get('q') ?? '').trim()
  const page = parsePageParam(searchParams.get('page'))
  const pageSize = parseSizeParam(searchParams.get('size'))

  const [draftQuery, setDraftQuery] = useState(appliedQuery)
  const prevAppliedRef = useRef(appliedQuery)
  useEffect(() => {
    if (prevAppliedRef.current !== appliedQuery) {
      prevAppliedRef.current = appliedQuery
      setDraftQuery(appliedQuery)
    }
  }, [appliedQuery])

  // Live debounced search on ports list
  useEffect(() => {
    const trimmed = draftQuery.trim()
    if (trimmed === appliedQuery) return
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams()
      if (trimmed) next.set('q', trimmed)
      if (pageSize !== 20) next.set('size', String(pageSize))
      setSearchParams(next, { replace: true })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [draftQuery, appliedQuery, pageSize, setSearchParams])

  const [reloadTick, setReloadTick] = useState(0)
  const listKey = `${appliedQuery}|${page}|${pageSize}|${reloadTick}`
  const listSeqRef = useRef(0)

  const [portsPage, setPortsPage] = useState<FleetPage<FleetPort> | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  // Selected port & independent paginated destinations state (Task 01.2, 03.1, 06) — keyed for zero stale frames
  const [selectedPort, setSelectedPort] = useState<FleetPort | null>(null)
  const [destDraftQuery, setDestDraftQuery] = useState('')
  const [destAppliedQuery, setDestAppliedQuery] = useState('')
  const [destPageIdx, setDestPageIdx] = useState(0)

  // Live debounced search on port destinations list
  useEffect(() => {
    if (!selectedPort) return
    const trimmed = destDraftQuery.trim()
    if (trimmed === destAppliedQuery) return
    const timer = window.setTimeout(() => {
      setDestAppliedQuery(trimmed)
      setDestPageIdx(0)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [destDraftQuery, destAppliedQuery, selectedPort])
  const [destTick, setDestTick] = useState(0)
  const destSeqRef = useRef(0)

  const destReqKey = selectedPort
    ? `${selectedPort.id}|${destAppliedQuery}|${destPageIdx}|${destTick}|${reloadTick}`
    : ''
  const [destState, setDestState] = useState<{
    key: string
    portId: string | null
    page: FleetPage<FleetDestination> | null
    error: string | null
  }>({
    key: '',
    portId: null,
    page: null,
    error: null,
  })
  const destLoading = Boolean(destReqKey && destState.key !== destReqKey)
  const destinationsPage = destState.key === destReqKey ? destState.page : null
  const destPortId = destState.key === destReqKey ? destState.portId : null
  const destError = destState.key === destReqKey ? destState.error : null

  const [modal, setModal] = useState<'port' | 'destination' | null>(null)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [countryOrDetails, setCountryOrDetails] = useState('VN')
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)

  const loading = settledKey !== listKey

  function updatePortsUrl(nextQ: string, nextPage: number, nextSize: number = pageSize) {
    const next = new URLSearchParams()
    const trimmed = nextQ.trim()
    if (trimmed) next.set('q', trimmed)
    if (nextPage > 0) next.set('page', String(nextPage + 1))
    if (nextSize !== 20) next.set('size', String(nextSize))
    setSearchParams(next, { replace: false })
  }

  useEffect(() => {
    const controller = new AbortController()
    const seq = ++listSeqRef.current
    listPorts({ q: appliedQuery, page, size: pageSize, signal: controller.signal })
      .then(res => {
        if (controller.signal.aborted || seq !== listSeqRef.current) return
        setPortsPage(res)
        setError(null)
        setSettledKey(listKey)
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== listSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setPortsPage(null)
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh mục cảng.')
        setSettledKey(listKey)
      })
    return () => controller.abort()
  }, [appliedQuery, page, pageSize, listKey])

  useEffect(() => {
    if (!selectedPort || !destReqKey) {
      return
    }
    const currentPortId = selectedPort.id
    const seq = ++destSeqRef.current
    const controller = new AbortController()
    listPortDestinations({
      portId: currentPortId,
      q: destAppliedQuery,
      page: destPageIdx,
      size: DEST_PAGE_SIZE,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== destSeqRef.current) return
        setDestState({ key: destReqKey, portId: currentPortId, page: res, error: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== destSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setDestState({
          key: destReqKey,
          portId: currentPortId,
          page: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách điểm đến.',
        })
      })
    return () => controller.abort()
  }, [selectedPort, destAppliedQuery, destPageIdx, destReqKey])

  function handlePortSearchSubmit(e: FormEvent) {
    e.preventDefault()
    const trimmed = draftQuery.trim()
    if (!trimmed && !appliedQuery) {
      setDraftQuery('')
      return
    }
    setDraftQuery(trimmed)
    updatePortsUrl(trimmed, 0, pageSize)
  }

  function handleResetPorts() {
    setDraftQuery('')
    updatePortsUrl('', 0, 20)
  }

  function handleDestSearchSubmit(e: FormEvent) {
    e.preventDefault()
    const trimmed = destDraftQuery.trim()
    if (!trimmed && !destAppliedQuery) {
      setDestDraftQuery('')
      return
    }
    setDestDraftQuery(trimmed)
    setDestAppliedQuery(trimmed)
    setDestPageIdx(0)
  }

  function handleResetDestinations() {
    setDestDraftQuery('')
    setDestAppliedQuery('')
    setDestPageIdx(0)
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (savingRef.current) return
    if (!code.trim() || !name.trim()) {
      setFormError('Vui lòng nhập đầy đủ mã và tên.')
      return
    }
    savingRef.current = true
    setSaving(true)
    setFormError(null)
    try {
      if (modal === 'port') {
        const created = await createPort({ code, name, countryCode: countryOrDetails || 'VN' })
        setSelectedPort(created)
        setDestDraftQuery('')
        setDestAppliedQuery('')
        setDestPageIdx(0)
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
      savingRef.current = false
      setSaving(false)
    }
  }

  const destReady = Boolean(selectedPort && destPortId === selectedPort.id && !destLoading && !destError)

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
            onSubmit={handlePortSearchSubmit}
            actions={
              <div className={styles.actionRow}>
                <Button type="submit" tone="secondary" autoWidth>
                  Tìm kiếm
                </Button>
                {(draftQuery || appliedQuery || page > 0 || pageSize !== 20) && (
                  <Button type="button" tone="text" autoWidth onClick={handleResetPorts}>
                    Đặt lại
                  </Button>
                )}
              </div>
            }
          >
            <Field htmlFor="ports-search" label="Tên hoặc mã cảng">
              <input
                id="ports-search"
                type="search"
                maxLength={100}
                placeholder="Nhập tên hoặc mã cảng…"
                value={draftQuery}
                onChange={e => setDraftQuery(e.target.value)}
              />
            </Field>
          </ListFilters>

          {error ? (
            <Notice tone="error" title="Không thể tải danh mục cảng">
              <div>{error}</div>
              <div style={{ marginTop: 8 }}>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                  Thử lại
                </Button>
              </div>
            </Notice>
          ) : loading && !portsPage ? (
            <Loading label="Đang tải danh mục cảng…" />
          ) : portsPage && portsPage.items.length === 0 ? (
            appliedQuery ? (
              <Empty title="Không tìm thấy cảng phù hợp.">
                <div style={{ marginTop: 8 }}>
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={handleResetPorts}>
                    Đặt lại bộ lọc
                  </Button>
                </div>
              </Empty>
            ) : (
              <Empty title="Chưa có cảng nào." />
            )
          ) : portsPage ? (
            <>
              <div className={styles.desktopTable}>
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
                                setDestDraftQuery('')
                                setDestAppliedQuery('')
                                setDestPageIdx(0)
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
              </div>

              <div className={styles.mobileList} aria-label="Danh mục cảng">
                {portsPage.items.map(port => (
                  <article key={port.id} className={styles.mobileCard}>
                    <div className={styles.mobileCardTop}>
                      <EntityIdentity name={port.name} code={port.code} />
                      <span>{formatPortCountry(port.countryCode)}</span>
                    </div>
                    <div className={styles.mobileCardActions}>
                      <Button
                        type="button"
                        tone={selectedPort?.id === port.id ? 'primary' : 'secondary'}
                        size="compact"
                        autoWidth
                        onClick={() => {
                          if (selectedPort?.id !== port.id) {
                            setDestDraftQuery('')
                            setDestAppliedQuery('')
                            setDestPageIdx(0)
                            setSelectedPort(port)
                          }
                        }}
                      >
                        {selectedPort?.id === port.id ? 'Đang xem' : 'Điểm đến'}
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
              <HrPagination
                page={page + 1}
                pageSize={pageSize}
                totalItems={portsPage.total}
                pageSizeOptions={PAGE_SIZE_OPTIONS}
                itemLabel="cảng"
                ariaLabel="Phân trang danh mục cảng"
                onPageChange={next1Based => updatePortsUrl(appliedQuery, Math.max(0, next1Based - 1), pageSize)}
                onPageSizeChange={nextSize => updatePortsUrl(appliedQuery, 0, nextSize)}
              />
            </>
          ) : null}
        </Panel>

        <Panel
          title={
            selectedPort
              ? `Điểm đến thuộc ${selectedPort.name} (${selectedPort.code})${destinationsPage && destReady ? ` · ${destinationsPage.total}` : ''}`
              : 'Điểm đến bờ'
          }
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
            <Empty title="Chọn một cảng để xem các điểm đến trực thuộc." />
          ) : (
            <div className={styles.stack}>
              <ListFilters
                label="Tìm điểm đến bờ"
                onSubmit={handleDestSearchSubmit}
                actions={
                  <div className={styles.actionRow}>
                    <Button type="submit" tone="secondary" autoWidth>
                      Tìm kiếm
                    </Button>
                    {(destDraftQuery || destAppliedQuery || destPageIdx > 0) && (
                      <Button type="button" tone="text" autoWidth onClick={handleResetDestinations}>
                        Đặt lại
                      </Button>
                    )}
                  </div>
                }
              >
                <Field htmlFor="dest-search" label="Tên điểm đến">
                  <input
                    id="dest-search"
                    type="search"
                    placeholder="Nhập tên điểm đến…"
                    value={destDraftQuery}
                    onChange={e => setDestDraftQuery(e.target.value)}
                  />
                </Field>
              </ListFilters>

              {destError ? (
                <Notice tone="error" title="Không thể tải danh sách điểm đến.">
                  <div>{destError}</div>
                  <div style={{ marginTop: 8 }}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setDestTick(t => t + 1)}>
                      Thử lại
                    </Button>
                  </div>
                </Notice>
              ) : destLoading || !destReady ? (
                <Loading label={`Đang tải điểm đến thuộc ${selectedPort.name}…`} />
              ) : !destinationsPage || destinationsPage.items.length === 0 ? (
                destAppliedQuery ? (
                  <Empty title="Không tìm thấy điểm đến phù hợp.">
                    <div style={{ marginTop: 8 }}>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={handleResetDestinations}>
                        Đặt lại bộ lọc
                      </Button>
                    </div>
                  </Empty>
                ) : (
                  <Empty title="Chưa có điểm đến tại cảng này." />
                )
              ) : (
                <>
                  <div className={styles.desktopTable}>
                    <DataTable label="Điểm đến bờ" headers={['Điểm đến', 'Mô tả']}>
                      {destinationsPage.items.map(dest => (
                        <tr key={dest.id}>
                          <td className={styles.nowrap}>
                            <EntityIdentity name={dest.name} code={dest.code} />
                          </td>
                          <td>{dest.details ?? '—'}</td>
                        </tr>
                      ))}
                    </DataTable>
                  </div>
                  <div className={styles.mobileList} aria-label="Điểm đến bờ">
                    {destinationsPage.items.map(dest => (
                      <article key={dest.id} className={styles.mobileCard}>
                        <EntityIdentity name={dest.name} code={dest.code} />
                        {dest.details && <div className={styles.mobileCardMeta}>{dest.details}</div>}
                      </article>
                    ))}
                  </div>
                  <HrPagination
                    page={destPageIdx + 1}
                    pageSize={DEST_PAGE_SIZE}
                    totalItems={destinationsPage.total}
                    itemLabel="điểm đến"
                    ariaLabel="Phân trang điểm đến bờ"
                    onPageChange={next1Based => setDestPageIdx(Math.max(0, next1Based - 1))}
                  />
                </>
              )}
            </div>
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
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={saving} onClick={() => setModal(null)}>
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
