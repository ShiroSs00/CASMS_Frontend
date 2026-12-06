import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { journeyTime } from '@/shared/lib/journey-time'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Modal, Notice, PageHeader, Panel, RecordFacts } from '@/shared/ui'
import { passengerChargeApi, type ChargeFilters, type PortOption } from '../api/passenger-charge-api'
import {
  KNOWN_TAX_CODE_SUGGESTIONS,
  canonicalDecimal,
  chargeErrorMessage,
  chargeStatusLabels,
  chargeStatusTones,
  eventLabels,
  exactAmount,
  filterChargeRows,
  isTax,
  isoToVietnameseDate,
  parseVietnameseDateToIso,
  passengerLabels,
  requiresSourceUrl,
  resolveChargeStatus,
  shiftDecimal,
  sourceHref,
  sourceLabels,
  trafficLabels,
  type Charge,
  type ChargeBusinessStatus,
  type ChargeKind,
  type ChargeRecord,
  type Fee,
} from '../model/passenger-charge'
import styles from './PassengerCharges.module.css'

const tabMeta = {
  tax: { label: 'Danh mục thuế', path: '/operations/tax-rates', createLabel: 'Thêm mức thuế' },
  fee: { label: 'Biểu phí cảng', path: '/operations/port-passenger-fees', createLabel: 'Thêm khoản phí' },
} as const

const STATUS_FILTER_ORDER: ('ALL' | ChargeBusinessStatus)[] = ['ALL', 'ACTIVE', 'UPCOMING', 'DISABLED', 'EXPIRED']
const PAGE_SIZE = 15

const regionNames = new Intl.DisplayNames('vi-VN', { type: 'region' })
const countryName = (code: string) => /^[A-Z]{2}$/.test(code) ? regionNames.of(code) ?? code : 'Chưa xác minh'
const selectOptions = (rows: Record<string, string>) => Object.entries(rows).map(([value, label]) => (
  <option key={value} value={value}>{label}</option>
))
const formatDate = (value: string | null) => value ? value.split('-').reverse().join('/') : 'Không giới hạn'

function useCompactLayout(ref: RefObject<HTMLDivElement | null>, breakpoint = 900) {
  const [compact, setCompact] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 1024 : false))
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const update = (width: number) => {
      if (width > 0) setCompact(width < breakpoint)
    }
    update(node.getBoundingClientRect().width)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) update(entry.contentRect.width)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref, breakpoint])
  return compact
}

function VietnameseDateInput({
  id,
  name,
  defaultIso = '',
  required = false,
  onIsoChange,
}: {
  id: string
  name: string
  defaultIso?: string
  required?: boolean
  onIsoChange?: (iso: string) => void
}) {
  const [iso, setIso] = useState(defaultIso)
  const [text, setText] = useState(() => isoToVietnameseDate(defaultIso))

  function handleTextChange(raw: string) {
    setText(raw)
    const parsed = parseVietnameseDateToIso(raw)
    const nextIso = parsed ?? ''
    setIso(nextIso)
    onIsoChange?.(nextIso)
  }

  function handlePickerChange(nextIso: string) {
    setIso(nextIso)
    setText(isoToVietnameseDate(nextIso))
    onIsoChange?.(nextIso)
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
        onChange={event => handleTextChange(event.target.value)}
      />
      <input type="hidden" name={name} value={iso} />
      <input type="hidden" name={`${name}Text`} value={text} />
      <span className={styles.datePickerTrigger} title="Chọn ngày trên lịch">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="2" y="3" width="12" height="11" rx="2" stroke="currentColor" strokeWidth="1.4" />
          <path d="M5 1.5V4M11 1.5V4M2 6.5H14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        <input
          type="date"
          className={styles.dateNativeInput}
          aria-label="Chọn ngày trên lịch"
          value={iso}
          onChange={event => handlePickerChange(event.target.value)}
        />
      </span>
    </div>
  )
}

export function PassengerChargeCatalog({ kind }: { kind: ChargeKind }) {
  const access = useSessionAccess()
  return <Catalog key={`${access.userId}:${kind}`} kind={kind} />
}

function Catalog({ kind }: { kind: ChargeKind }) {
  const access = useSessionAccess()
  const canEdit = access.roles.includes('OPERATIONS_MANAGER') && access.has('PORT_UPDATE')
  const [serverFilters, setServerFilters] = useState<ChargeFilters>({})
  const [statusFilter, setStatusFilter] = useState<'ALL' | ChargeBusinessStatus>('ALL')
  const [taxSearch, setTaxSearch] = useState('')
  const [feeKeywordDraft, setFeeKeywordDraft] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [filterFormKey, setFilterFormKey] = useState(0)
  const [page, setPage] = useState(0)
  const [editor, setEditor] = useState<{ record?: ChargeRecord; replace: boolean } | null>(null)
  const [notice, setNotice] = useState('')
  const catalogSurfaceRef = useRef<HTMLDivElement>(null)
  const isCompact = useCompactLayout(catalogSurfaceRef, 960)

  const list = useReadQuery(
    JSON.stringify(['ops-charge', kind, serverFilters]),
    useCallback(signal => passengerChargeApi.list(kind, serverFilters, signal), [kind, serverFilters]),
  )
  const ports = useReadQuery('ops-charge-active-ports', passengerChargeApi.ports)
  const countries = useMemo(
    () => [...new Set((ports.data ?? []).map(port => port.countryCode))].sort(),
    [ports.data],
  )
  const portNames = useMemo(
    () => new Map(ports.data?.map(port => [port.portId, port.portName])),
    [ports.data],
  )

  const allRows = useMemo(() => list.data ?? [], [list.data])
  const statusCounts = useMemo(() => {
    const counts: Record<'ALL' | ChargeBusinessStatus, number> = {
      ALL: allRows.length,
      ACTIVE: 0,
      UPCOMING: 0,
      DISABLED: 0,
      EXPIRED: 0,
    }
    for (const row of allRows) {
      counts[resolveChargeStatus(row.data)] += 1
    }
    return counts
  }, [allRows])

  const filteredRows = useMemo(
    () => filterChargeRows(allRows, { statusFilter, taxSearch: kind === 'tax' ? taxSearch : '' }),
    [allRows, statusFilter, taxSearch, kind],
  )

  const activeServerFilterCount = useMemo(
    () => Object.entries(serverFilters).filter(([key, value]) => key !== 'keyword' && value !== undefined && value !== '').length,
    [serverFilters],
  )
  const hasAnyFilter = Boolean(
    activeServerFilterCount > 0
    || serverFilters.keyword
    || statusFilter !== 'ALL'
    || (kind === 'tax' && taxSearch.trim()),
  )

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages - 1)
  const visibleRows = filteredRows.slice(currentPage * PAGE_SIZE, currentPage * PAGE_SIZE + PAGE_SIZE)

  function applyAdvancedFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const next: ChargeFilters = {}
    for (const [key, value] of fields.entries()) {
      if (key.endsWith('Text')) continue
      const trimmed = String(value).trim()
      if (trimmed) next[key as keyof ChargeFilters] = trimmed
    }
    if (kind === 'fee' && feeKeywordDraft.trim()) {
      next.keyword = feeKeywordDraft.trim()
    }
    setServerFilters(next)
    setPage(0)
  }

  function applyFeeKeywordSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setServerFilters(previous => ({
      ...previous,
      keyword: feeKeywordDraft.trim() || undefined,
    }))
    setPage(0)
  }

  function resetAllFilters() {
    setServerFilters({})
    setStatusFilter('ALL')
    setTaxSearch('')
    setFeeKeywordDraft('')
    setFilterFormKey(value => value + 1)
    setPage(0)
  }

  return (
    <div className={styles.workspace}>
      <PageHeader
        title="Thuế và phí cảng"
        description="Quản lý chính sách thuế và biểu phí áp dụng cho hành trình."
        breadcrumbItems={[
          { label: 'Điều hành', to: '/operations' },
          { label: 'Thuế và phí cảng', to: tabMeta[kind].path },
        ]}
        actions={canEdit && (
          <Button
            disabled={list.stale}
            onClick={() => {
              setNotice('')
              setEditor({ replace: false })
            }}
          >
            {tabMeta[kind].createLabel}
          </Button>
        )}
      />

      <nav aria-label="Thuế và phí cảng" className={styles.tabNav}>
        <ButtonLink
          tone={kind === 'tax' ? 'primary' : 'secondary'}
          size="compact"
          autoWidth
          to={tabMeta.tax.path}
          aria-current={kind === 'tax' ? 'page' : undefined}
        >
          {tabMeta.tax.label}
        </ButtonLink>
        <ButtonLink
          tone={kind === 'fee' ? 'primary' : 'secondary'}
          size="compact"
          autoWidth
          to={tabMeta.fee.path}
          aria-current={kind === 'fee' ? 'page' : undefined}
        >
          {tabMeta.fee.label}
        </ButtonLink>
      </nav>

      {notice && <Notice title="Kết quả cập nhật" tone="success" role="status">{notice}</Notice>}

      <Panel>
        <div className={styles.statusTabs} role="group" aria-label="Lọc nhanh theo trạng thái áp dụng">
          {STATUS_FILTER_ORDER.map(statusKey => {
            const active = statusFilter === statusKey
            const label = statusKey === 'ALL' ? 'Tất cả' : chargeStatusLabels[statusKey]
            return (
              <Button
                key={statusKey}
                size="compact"
                autoWidth
                tone={active ? 'primary' : 'secondary'}
                aria-pressed={active}
                onClick={() => {
                  setStatusFilter(statusKey)
                  setPage(0)
                }}
              >
                {label} ({statusCounts[statusKey]})
              </Button>
            )
          })}
        </div>

        <div className={styles.toolbar}>
          {kind === 'tax' ? (
            <div className={styles.searchGroup}>
              <Field htmlFor="tax-quick-search" label="Tìm chính sách thuế">
                <input
                  id="tax-quick-search"
                  type="search"
                  placeholder="Tìm theo tên thuế, mã thuế hoặc căn cứ…"
                  value={taxSearch}
                  onChange={event => {
                    setTaxSearch(event.target.value)
                    setPage(0)
                  }}
                />
              </Field>
            </div>
          ) : (
            <form className={styles.searchGroup} onSubmit={applyFeeKeywordSearch}>
              <Field htmlFor="fee-keyword-search" label="Tìm biểu phí cảng">
                <input
                  id="fee-keyword-search"
                  type="search"
                  placeholder="Tìm theo tên cảng, mã cảng hoặc quốc gia…"
                  value={feeKeywordDraft}
                  onChange={event => setFeeKeywordDraft(event.target.value)}
                />
              </Field>
              <Button type="submit" tone="secondary" size="compact" autoWidth>Tìm kiếm</Button>
            </form>
          )}

          <div className={styles.toolbarActions}>
            <Button
              tone="secondary"
              size="compact"
              autoWidth
              aria-expanded={filtersOpen}
              aria-controls="charge-advanced-filters"
              onClick={() => setFiltersOpen(open => !open)}
            >
              Bộ lọc{activeServerFilterCount > 0 ? ` (${activeServerFilterCount})` : ''}
            </Button>
            {hasAnyFilter && (
              <Button tone="text" size="compact" autoWidth onClick={resetAllFilters}>
                Đặt lại bộ lọc
              </Button>
            )}
            <span className={styles.resultMeta} role="status">
              {filteredRows.length === allRows.length
                ? `${allRows.length} bản ghi`
                : `Hiển thị ${filteredRows.length}/${allRows.length} bản ghi`}
            </span>
          </div>
        </div>

        {filtersOpen && (
          <form
            key={filterFormKey}
            id="charge-advanced-filters"
            className={styles.advancedFilters}
            onSubmit={applyAdvancedFilters}
          >
            <div className={styles.filters}>
              {kind === 'tax' && (
                <Field htmlFor="charge-code" label="Mã thuế">
                  <input
                    id="charge-code"
                    name="taxCode"
                    list="filter-tax-codes"
                    maxLength={80}
                    pattern="[A-Z0-9_]+"
                    defaultValue={String(serverFilters.taxCode ?? '')}
                  />
                  <datalist id="filter-tax-codes">
                    {KNOWN_TAX_CODE_SUGGESTIONS.map(item => (
                      <option key={item.code} value={item.code}>{item.label}</option>
                    ))}
                  </datalist>
                </Field>
              )}
              <Field htmlFor="charge-country" label="Mã quốc gia">
                <input
                  id="charge-country"
                  name="countryCode"
                  list="ops-countries"
                  maxLength={2}
                  pattern="[A-Z]{2}"
                  placeholder="VD: VN"
                  defaultValue={String(serverFilters.countryCode ?? '')}
                />
                <datalist id="ops-countries">
                  {countries.map(code => <option key={code} value={code}>{countryName(code)}</option>)}
                </datalist>
              </Field>
              {kind === 'fee' && (
                <>
                  <Field htmlFor="filter-port" label="Cảng">
                    <select id="filter-port" name="portId" defaultValue={String(serverFilters.portId ?? '')}>
                      <option value="">Tất cả</option>
                      {(ports.data ?? []).map(row => <option key={row.portId} value={row.portId}>{row.portName}</option>)}
                    </select>
                  </Field>
                  <Field htmlFor="filter-traffic" label="Tuyến">
                    <select id="filter-traffic" name="trafficScope" defaultValue={String(serverFilters.trafficScope ?? '')}>
                      <option value="">Tất cả</option>
                      {selectOptions(trafficLabels)}
                    </select>
                  </Field>
                  <Field htmlFor="filter-passenger" label="Hành khách">
                    <select id="filter-passenger" name="passengerScope" defaultValue={String(serverFilters.passengerScope ?? '')}>
                      <option value="">Tất cả</option>
                      {selectOptions(passengerLabels)}
                    </select>
                  </Field>
                  <Field htmlFor="filter-event" label="Thời điểm thu">
                    <select id="filter-event" name="chargeEvent" defaultValue={String(serverFilters.chargeEvent ?? '')}>
                      <option value="">Tất cả</option>
                      {selectOptions(eventLabels)}
                    </select>
                  </Field>
                </>
              )}
              <Field htmlFor="charge-date" label="Hiệu lực vào ngày">
                <VietnameseDateInput id="charge-date" name="effectiveOn" defaultIso={String(serverFilters.effectiveOn ?? '')} />
              </Field>
              <Field htmlFor="charge-active" label="Trạng thái kích hoạt">
                <select id="charge-active" name="active" defaultValue={String(serverFilters.active ?? '')}>
                  <option value="">Tất cả</option>
                  <option value="true">Đang kích hoạt</option>
                  <option value="false">Ngừng sử dụng</option>
                </select>
              </Field>
            </div>
            <div className={styles.actions}>
              <Button type="submit" tone="secondary" size="compact" autoWidth>Áp dụng bộ lọc</Button>
              <Button type="button" tone="text" size="compact" autoWidth onClick={resetAllFilters}>Đặt lại bộ lọc</Button>
            </div>
          </form>
        )}

        {ports.error && kind === 'fee' && (
          <Notice title="Chưa đọc được tên cảng" tone="warning">
            <Button tone="secondary" size="compact" autoWidth onClick={ports.retry}>Tải lại danh mục cảng</Button>
          </Notice>
        )}
        {(list.loading || list.refreshing) && <Loading label="Đang tải danh mục…" />}
        {list.error && (
          <Notice title="Chưa tải được danh mục" tone="error">
            <p>{list.error.message}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={list.retry}>Tải lại</Button>
          </Notice>
        )}
        {!list.stale && !filteredRows.length && (
          <Empty title={hasAnyFilter ? 'Không có bản ghi phù hợp với bộ lọc hiện tại' : 'Chưa có bản ghi trong danh mục'}>
            {hasAnyFilter && (
              <Button tone="secondary" size="compact" autoWidth onClick={resetAllFilters}>Đặt lại bộ lọc</Button>
            )}
          </Empty>
        )}

        <div ref={catalogSurfaceRef} className={styles.catalogSurface}>
        {visibleRows.length > 0 && (
          <>
            {isCompact ? (
              <div className={styles.recordCards} role="list" aria-label={tabMeta[kind].label}>
                {visibleRows.map(record => {
                  const data = record.data
                  const tax = isTax(data)
                  const href = sourceHref(data.sourceUrl)
                  const status = resolveChargeStatus(data)
                  return (
                    <article key={record.id} data-charge-id={record.id} role="listitem" className={styles.recordCard}>
                      <div className={styles.cardHeader}>
                        <div className={styles.cardIdentity}>
                          <strong>{tax ? data.nameVi : (portNames.get(data.portId) ?? 'Chưa xác minh tên cảng')}</strong>
                          {!tax && <p className={styles.subText}>{data.nameVi}</p>}
                          <p className={styles.metaCode}>{tax ? data.taxCode : data.feeCode}</p>
                        </div>
                        <div className={styles.cardBadge}>
                          <Badge label={chargeStatusLabels[status]} tone={chargeStatusTones[status]} />
                        </div>
                      </div>

                      <div className={styles.cardMetrics}>
                        {tax ? (
                          <strong className={styles.rateValue}>{exactAmount(shiftDecimal(data.rate, 2))}%</strong>
                        ) : (
                          <>
                            <strong className={styles.rateValue}>{exactAmount(data.amount)} {data.currencyCode}</strong>
                            <span className={styles.subText}>{data.vatIncluded ? 'Đã gồm VAT' : 'Chưa gồm VAT'}</span>
                            <span className={styles.sourceTag}>{sourceLabels[data.sourceKind]}</span>
                          </>
                        )}
                      </div>

                      <dl className={styles.cardMetaGrid}>
                        <div className={styles.cardMetaItem}>
                          <dt>{tax ? 'Phạm vi' : 'Phạm vi áp dụng'}</dt>
                          <dd>
                            {tax ? (
                              <>
                                <span>{countryName(data.countryCode)}</span>
                                <p className={styles.subText}>{data.applicabilityNote}</p>
                              </>
                            ) : (
                              <>
                                <span>{trafficLabels[data.trafficScope]} · {passengerLabels[data.passengerScope]}</span>
                                <p className={styles.subText}>{eventLabels[data.chargeEvent]}</p>
                              </>
                            )}
                          </dd>
                        </div>
                        <div className={styles.cardMetaItem}>
                          <dt>Thời hạn áp dụng</dt>
                          <dd>
                            <p className={styles.periodText}>{formatDate(data.effectiveFrom)} – {formatDate(data.effectiveTo)}</p>
                            {data.effectiveTo && <p className={styles.mutedHint}>Không áp dụng từ {formatDate(data.effectiveTo)}</p>}
                          </dd>
                        </div>
                      </dl>

                      <details className={styles.evidenceDetails}>
                        <summary>Căn cứ &amp; chi tiết</summary>
                        <dl className={styles.evidenceFacts}>
                          <div><dt>Tên tiếng Anh</dt><dd>{data.nameEn}</dd></div>
                          <div>
                            <dt>Căn cứ</dt>
                            <dd>
                              {href ? <a href={href} target="_blank" rel="noreferrer">{data.sourceRef}</a> : data.sourceRef}
                            </dd>
                          </div>
                          <div><dt>Ghi chú áp dụng</dt><dd>{data.applicabilityNote}</dd></div>
                          <div><dt>Cập nhật lúc</dt><dd>{journeyTime(record.updatedAt)}</dd></div>
                        </dl>
                      </details>

                      {canEdit && (
                        <div className={styles.cardActions}>
                          <Button
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={list.stale}
                            onClick={() => setEditor({ record, replace: false })}
                          >
                            Sửa hiệu lực
                          </Button>
                          <Button
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={list.stale}
                            onClick={() => setEditor({ record, replace: true })}
                          >
                            Tạo mức mới
                          </Button>
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className={styles.tableScroll}>
                <DataTable
                  label={tabMeta[kind].label}
                  headers={kind === 'tax'
                    ? ['Chính sách thuế', 'Thuế suất', 'Phạm vi', 'Thời hạn áp dụng', 'Trạng thái', ...(canEdit ? ['Thao tác'] : [])]
                    : ['Biểu phí & Cảng', 'Mức thu', 'Phạm vi áp dụng', 'Thời hạn áp dụng', 'Trạng thái', ...(canEdit ? ['Thao tác'] : [])]}
                >
                  {visibleRows.map(record => {
                    const data = record.data
                    const tax = isTax(data)
                    const href = sourceHref(data.sourceUrl)
                    const status = resolveChargeStatus(data)
                    return (
                      <tr key={record.id} data-charge-id={record.id}>
                        <th scope="row">
                          <strong>{tax ? data.nameVi : (portNames.get(data.portId) ?? 'Chưa xác minh tên cảng')}</strong>
                          {tax ? (
                            <p className={styles.metaCode}>{data.taxCode}</p>
                          ) : (
                            <>
                              <p className={styles.subText}>{data.nameVi}</p>
                              <p className={styles.metaCode}>{data.feeCode}</p>
                            </>
                          )}
                        </th>
                        <td className={styles.numericCell}>
                          {tax ? (
                            <strong className={styles.rateValue}>{exactAmount(shiftDecimal(data.rate, 2))}%</strong>
                          ) : (
                            <>
                              <strong className={styles.rateValue}>{exactAmount(data.amount)} {data.currencyCode}</strong>
                              <p className={styles.subText}>{data.vatIncluded ? 'Đã gồm VAT' : 'Chưa gồm VAT'}</p>
                              <p className={styles.sourceTag}>{sourceLabels[data.sourceKind]}</p>
                            </>
                          )}
                        </td>
                        <td>
                          {tax ? (
                            <>
                              <span>{countryName(data.countryCode)}</span>
                              <p className={styles.subText}>{data.applicabilityNote}</p>
                            </>
                          ) : (
                            <>
                              <span>{trafficLabels[data.trafficScope]} · {passengerLabels[data.passengerScope]}</span>
                              <p className={styles.subText}>{eventLabels[data.chargeEvent]}</p>
                            </>
                          )}
                        </td>
                        <td>
                          <p className={styles.periodText}>{formatDate(data.effectiveFrom)} – {formatDate(data.effectiveTo)}</p>
                          {data.effectiveTo && <p className={styles.mutedHint}>Không áp dụng từ {formatDate(data.effectiveTo)}</p>}
                        </td>
                        <td className={styles.statusCell}>
                          <Badge label={chargeStatusLabels[status]} tone={chargeStatusTones[status]} />
                          <details className={styles.evidenceDetails}>
                            <summary>Căn cứ &amp; chi tiết</summary>
                            <dl className={styles.evidenceFacts}>
                              <div><dt>Tên tiếng Anh</dt><dd>{data.nameEn}</dd></div>
                              <div>
                                <dt>Căn cứ</dt>
                                <dd>
                                  {href ? <a href={href} target="_blank" rel="noreferrer">{data.sourceRef}</a> : data.sourceRef}
                                </dd>
                              </div>
                              <div><dt>Ghi chú áp dụng</dt><dd>{data.applicabilityNote}</dd></div>
                              <div><dt>Cập nhật lúc</dt><dd>{journeyTime(record.updatedAt)}</dd></div>
                            </dl>
                          </details>
                        </td>
                        {canEdit && (
                          <td>
                            <div className={styles.rowActions}>
                              <Button
                                tone="secondary"
                                size="compact"
                                autoWidth
                                disabled={list.stale}
                                onClick={() => setEditor({ record, replace: false })}
                              >
                                Sửa hiệu lực
                              </Button>
                              <Button
                                tone="secondary"
                                size="compact"
                                autoWidth
                                disabled={list.stale}
                                onClick={() => setEditor({ record, replace: true })}
                              >
                                Tạo mức mới
                              </Button>
                            </div>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </DataTable>
              </div>
            )}

            <div className={styles.pagination}>
              <span role="status">
                {filteredRows.length} bản ghi · Trang {currentPage + 1}/{totalPages}
              </span>
              <div className={styles.actions}>
                <Button size="compact" tone="secondary" autoWidth disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
                  Trang trước
                </Button>
                <Button size="compact" tone="secondary" autoWidth disabled={currentPage >= totalPages - 1} onClick={() => setPage(currentPage + 1)}>
                  Trang sau
                </Button>
              </div>
            </div>
          </>
        )}
        </div>
      </Panel>

      {editor && (
        <ChargeEditor
          kind={kind}
          countries={countries}
          ports={ports.data ?? []}
          portNames={portNames}
          portsReady={!ports.stale}
          canEdit={canEdit}
          {...editor}
          onClose={() => setEditor(null)}
          onReload={list.retry}
          onSaved={saved => {
            setEditor(null)
            const replacedNote = editor.replace && editor.record && saved.id !== editor.record.id
              ? ' (đã tạo phiên bản hiệu lực mới theo mã hệ thống)'
              : ''
            setNotice(`Đã lưu và xác minh bản ghi “${saved.data.nameVi}” từ máy chủ${replacedNote}.`)
            list.retry()
          }}
        />
      )}
    </div>
  )
}

function ChargeEditor({
  kind,
  record,
  replace,
  countries,
  ports,
  portNames,
  portsReady,
  canEdit,
  onClose,
  onReload,
  onSaved,
}: {
  kind: ChargeKind
  record?: ChargeRecord
  replace: boolean
  countries: string[]
  ports: PortOption[]
  portNames: Map<string, string>
  portsReady: boolean
  canEdit: boolean
  onClose: () => void
  onReload: () => void
  onSaved: (row: ChargeRecord) => void
}) {
  const id = useId()
  const lock = useRef(false)
  const alertAnchorRef = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [amountError, setAmountError] = useState('')
  const [sourceUrlError, setSourceUrlError] = useState('')
  const [fromDateError, setFromDateError] = useState('')
  const [toDateError, setToDateError] = useState('')
  const [unknown, setUnknown] = useState(false)
  const [stale, setStale] = useState(false)
  const [overlap, setOverlap] = useState(false)

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [])

  useEffect(() => {
    if (error || overlap || unknown || stale) {
      alertAnchorRef.current?.scrollIntoView({ behavior: 'auto', block: 'start' })
    }
  }, [error, overlap, unknown, stale])

  const old = record?.data
  const tax = kind === 'tax'
  const oldTax = old && isTax(old) ? old : null
  const oldFee = old && !isTax(old) ? old : null
  const periodOnly = Boolean(old && !replace)
  const [sourceKind, setSourceKind] = useState<Fee['sourceKind']>(oldFee?.sourceKind ?? 'PUBLISHED')
  const [effectiveToPreview, setEffectiveToPreview] = useState(replace ? '' : old?.effectiveTo ?? '')
  const urlRequired = requiresSourceUrl(kind, sourceKind)
  const fixedIdentity = (key: string) => Boolean(old) && ['taxCode', 'countryCode', 'portId', 'trafficScope', 'passengerScope', 'chargeEvent'].includes(key)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEdit || lock.current || unknown || stale || (!tax && !oldFee && !portsReady)) return
    const form = new FormData(event.currentTarget)
    const get = (key: string) => String(form.get(key) ?? (old as unknown as Record<string, unknown> | undefined)?.[key] ?? '').trim()

    setAmountError('')
    setSourceUrlError('')
    setFromDateError('')
    setToDateError('')
    setError('')
    setOverlap(false)

    const effectiveToText = String(form.get('effectiveToText') ?? '').trim()
    const parsedTo = effectiveToText ? parseVietnameseDateToIso(effectiveToText) : ''
    if (effectiveToText && parsedTo === null) {
      setToDateError('Nhập ngày theo định dạng dd/mm/yyyy (ví dụ: 02/01/2027).')
      return
    }
    const effectiveTo = parsedTo || null

    if (periodOnly && old) {
      const active = get('active') === 'true'
      if (effectiveTo && effectiveTo <= old.effectiveFrom) {
        setToDateError('Ngày hết hiệu lực phải sau ngày bắt đầu hiệu lực.')
        return
      }
      const input: Charge = { ...old, active, effectiveTo }
      await submit(input)
      return
    }

    const effectiveFromText = String(form.get('effectiveFromText') ?? '').trim()
    const parsedFrom = parseVietnameseDateToIso(effectiveFromText)
    if (!effectiveFromText || !parsedFrom) {
      setFromDateError('Nhập ngày theo định dạng dd/mm/yyyy (ví dụ: 02/01/2027).')
      return
    }

    const raw = tax ? get('rate') : get('amount')
    const decimal = raw.replace(',', '.')
    if (!(tax
      ? /^\d{1,3}(?:\.\d{1,4})?$/.test(decimal) && Number(decimal) <= 100
      : /^\d{1,15}(?:\.\d{1,4})?$/.test(decimal) && (get('currencyCode') !== 'VND' || !canonicalDecimal(decimal).includes('.')))) {
      setAmountError(tax
        ? 'Nhập phần trăm từ 0 đến 100, tối đa 4 chữ số thập phân.'
        : 'Nhập số không âm, tối đa 15 chữ số nguyên và 4 số thập phân. VND dùng số đồng nguyên.')
      return
    }

    const selectedSourceKind = (get('sourceKind') || sourceKind) as Fee['sourceKind']
    const sourceRef = get('sourceRef')
    if (!sourceRef) {
      setError('Căn cứ tham chiếu là thông tin bắt buộc.')
      return
    }
    const rawSourceUrl = String(form.get('sourceUrl') ?? '').trim()
    const normalizedSourceUrl = rawSourceUrl || null
    const common = {
      nameVi: get('nameVi'),
      nameEn: get('nameEn'),
      effectiveFrom: parsedFrom,
      effectiveTo,
      active: get('active') === 'true',
      sourceRef,
      sourceUrl: normalizedSourceUrl,
      applicabilityNote: get('applicabilityNote'),
    }

    if (common.effectiveTo && common.effectiveTo <= common.effectiveFrom) {
      setToDateError('Ngày hết hiệu lực phải sau ngày bắt đầu hiệu lực.')
      return
    }
    if (replace && old && common.effectiveFrom <= old.effectiveFrom) {
      setFromDateError('Ngày áp dụng mức mới phải sau ngày bắt đầu của bản ghi cũ.')
      return
    }
    const mustHaveUrl = requiresSourceUrl(kind, selectedSourceKind)
    if (mustHaveUrl && !common.sourceUrl) {
      setSourceUrlError('Nguồn này bắt buộc nhập URL căn cứ hợp lệ (HTTP hoặc HTTPS).')
      return
    }
    if (common.sourceUrl && !sourceHref(common.sourceUrl)) {
      setSourceUrlError('URL căn cứ chưa đúng định dạng HTTP hoặc HTTPS.')
      return
    }

    const input: Charge = tax
      ? {
          ...common,
          taxCode: get('taxCode'),
          countryCode: get('countryCode'),
          rate: shiftDecimal(decimal, -2),
        }
      : {
          ...common,
          portId: get('portId'),
          feeCode: get('feeCode'),
          trafficScope: get('trafficScope') as Fee['trafficScope'],
          passengerScope: get('passengerScope') as Fee['passengerScope'],
          chargeEvent: get('chargeEvent') as Fee['chargeEvent'],
          amount: canonicalDecimal(decimal),
          currencyCode: get('currencyCode') as Fee['currencyCode'],
          vatIncluded: get('vatIncluded') === 'true',
          sourceKind: selectedSourceKind,
        }
    await submit(input)
  }

  async function submit(input: Charge) {
    lock.current = true
    setBusy(true)
    try {
      onSaved(await passengerChargeApi.save(kind, input, record))
    } catch (cause) {
      setUnknown(mutationOutcomeUnknown(cause))
      const isOverlap = cause instanceof ApiError && cause.code === 'CHARGE_EFFECTIVE_PERIOD_OVERLAP'
      setOverlap(isOverlap)
      if (isOverlap) onReload()
      setStale(cause instanceof ApiError && cause.status === 409 && !cause.code)
      setError(chargeErrorMessage(cause))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const title = replace
    ? (tax ? 'Tạo mức thuế có hiệu lực mới' : 'Tạo mức phí cảng có hiệu lực mới')
    : periodOnly
      ? 'Sửa thời hạn và trạng thái'
      : (tax ? 'Thêm mức thuế' : 'Thêm khoản phí cảng')

  const showConditionalInternalGapHint = Boolean(
    replace && oldFee && oldFee.passengerScope === 'CRUISE_PASSENGER' && oldFee.sourceKind !== 'INTERNAL_POLICY',
  )

  const summaryFacts = old ? (
    <RecordFacts
      entries={isTax(old)
        ? [
            ['Chính sách thuế', old.nameVi],
            ['Mã thuế', old.taxCode],
            ['Quốc gia', countryName(old.countryCode)],
            ['Thuế suất hiện tại', `${exactAmount(shiftDecimal(old.rate, 2))}%`],
            ['Thời hạn hiện tại', `${formatDate(old.effectiveFrom)} – ${formatDate(old.effectiveTo)}`],
            ['Căn cứ', old.sourceRef],
          ]
        : [
            ['Cảng áp dụng', portNames.get(old.portId) ?? 'Chưa xác minh tên cảng'],
            ['Biểu phí', `${old.nameVi} (${old.feeCode})`],
            ['Phạm vi', `${trafficLabels[old.trafficScope]} · ${passengerLabels[old.passengerScope]} · ${eventLabels[old.chargeEvent]}`],
            ['Mức thu hiện tại', `${exactAmount(old.amount)} ${old.currencyCode} (${old.vatIncluded ? 'Đã gồm VAT' : 'Chưa gồm VAT'})`],
            ['Loại nguồn', sourceLabels[old.sourceKind]],
            ['Thời hạn hiện tại', `${formatDate(old.effectiveFrom)} – ${formatDate(old.effectiveTo)}`],
          ]}
    />
  ) : null

  return (
    <Modal
      variant="drawer"
      title={title}
      busy={busy}
      onClose={onClose}
      footer={(
        <>
          <Button tone="secondary" data-overlay-dismiss disabled={busy} onClick={onClose}>Đóng</Button>
          <Button
            type="submit"
            form={id}
            busy={busy}
            disabled={!canEdit || unknown || stale || (!tax && !oldFee && !portsReady)}
          >
            {replace ? 'Lưu mức mới' : periodOnly ? 'Lưu thời hạn' : 'Lưu bản ghi'}
          </Button>
        </>
      )}
    >
      <div ref={alertAnchorRef} />
      {error && <Notice title="Chưa lưu được bản ghi" tone="error" role="alert">{error}</Notice>}
      {overlap && (
        <Notice title="Phát hiện trùng khoảng hiệu lực" tone="warning">
          <p>Danh mục đã được làm mới để đối chiếu. Bản nháp vẫn được giữ nguyên — hãy điều chỉnh ngày hiệu lực rồi lưu lại.</p>
        </Notice>
      )}
      {(unknown || stale) && (
        <Notice title="Cần đối chiếu lại danh mục" tone="warning">
          <p>Nội dung nhập được giữ trong biểu mẫu. Tải lại danh mục để kiểm tra bản ghi trước khi thực hiện thao tác khác.</p>
          <Button tone="secondary" size="compact" autoWidth onClick={onReload}>Tải lại danh mục</Button>
        </Notice>
      )}

      <form id={id} onSubmit={event => void save(event)}>
        <fieldset className={styles.form} disabled={busy || !canEdit}>
          {periodOnly && old ? (
            <>
              <section className={styles.formSection}>
                <h3>Thông tin cố định của phiên bản</h3>
                {summaryFacts}
                <Notice title="Quy tắc sửa đổi danh mục" tone="info">
                  Thay đổi mức thuế, mức phí hoặc căn cứ pháp lý cần dùng thao tác “Tạo mức mới” để bảo toàn lịch sử hiệu lực.
                </Notice>
              </section>
              <section className={styles.formSection}>
                <h3>Thời hạn và trạng thái sử dụng</h3>
                <div className={styles.fieldPair}>
                  <Field
                    htmlFor={id + 'to'}
                    label="Hết hiệu lực từ"
                    error={toDateError || undefined}
                    hint={effectiveToPreview ? `Không áp dụng từ ${formatDate(effectiveToPreview)}.` : 'Định dạng dd/mm/yyyy · Không áp dụng từ ngày này.'}
                  >
                    <VietnameseDateInput
                      id={id + 'to'}
                      name="effectiveTo"
                      defaultIso={old.effectiveTo ?? ''}
                      onIsoChange={iso => {
                        setEffectiveToPreview(iso)
                        setToDateError('')
                      }}
                    />
                  </Field>
                  <Field htmlFor={id + 'active'} label="Trạng thái sử dụng">
                    <select id={id + 'active'} name="active" defaultValue={String(old.active)}>
                      <option value="true">Đang kích hoạt</option>
                      <option value="false">Ngừng sử dụng</option>
                    </select>
                  </Field>
                </div>
              </section>
            </>
          ) : (
            <>
              {replace && old && (
                <section className={styles.formSection}>
                  <h3>Phiên bản hiện tại</h3>
                  {summaryFacts}
                  <Notice title="Quy tắc tạo mức có hiệu lực mới" tone="info">
                    <p>Mức mới được lưu thành một bản ghi có thời hạn áp dụng mới. Mức cũ kết thúc hiệu lực theo quy định của hệ thống.</p>
                    {showConditionalInternalGapHint && (
                      <p>Nếu biểu phí mới có ngày kết thúc hoặc ngừng sử dụng và để lại khoảng trống hiệu lực, hệ thống có thể tự động nối khoảng trống bằng mức Quy ước nội bộ CASMS hiện có của cảng.</p>
                    )}
                  </Notice>
                </section>
              )}

              <section className={styles.formSection}>
                <h3>A. Thông tin chính sách</h3>
                {tax ? (
                  <Field htmlFor={id + 'taxCode'} label="Mã thuế *" hint="Chọn từ gợi ý phổ biến hoặc nhập mã hợp lệ.">
                    <input
                      id={id + 'taxCode'}
                      name="taxCode"
                      list={id + 'tax-codes'}
                      maxLength={80}
                      pattern="[A-Z0-9_]+"
                      readOnly={fixedIdentity('taxCode')}
                      required
                      defaultValue={oldTax?.taxCode ?? ''}
                    />
                    <datalist id={id + 'tax-codes'}>
                      {KNOWN_TAX_CODE_SUGGESTIONS.map(item => (
                        <option key={item.code} value={item.code}>{item.label}</option>
                      ))}
                    </datalist>
                  </Field>
                ) : (
                  <Field htmlFor={id + 'feeCode'} label="Mã phí *">
                    <input id={id + 'feeCode'} name="feeCode" maxLength={80} required defaultValue={oldFee?.feeCode ?? ''} />
                  </Field>
                )}
                <Field htmlFor={id + 'nameVi'} label="Tên tiếng Việt *">
                  <input id={id + 'nameVi'} name="nameVi" maxLength={200} required defaultValue={old?.nameVi ?? ''} />
                </Field>
                <Field htmlFor={id + 'nameEn'} label="Tên tiếng Anh *">
                  <input id={id + 'nameEn'} name="nameEn" maxLength={200} required defaultValue={old?.nameEn ?? ''} />
                </Field>
              </section>

              <section className={styles.formSection}>
                <h3>B. Phạm vi áp dụng</h3>
                {tax ? (
                  <Field htmlFor={id + 'countryCode'} label="Mã quốc gia *" hint="Mã ISO 2 ký tự, ví dụ: VN.">
                    <input
                      id={id + 'countryCode'}
                      name="countryCode"
                      list={id + 'countries'}
                      pattern="[A-Z]{2}"
                      maxLength={2}
                      required
                      readOnly={fixedIdentity('countryCode')}
                      defaultValue={oldTax?.countryCode ?? ''}
                    />
                    <datalist id={id + 'countries'}>
                      {countries.map(code => <option key={code} value={code}>{countryName(code)}</option>)}
                    </datalist>
                  </Field>
                ) : (
                  <>
                    <Field htmlFor={id + 'portId'} label="Cảng *">
                      <select id={id + 'portId'} name="portId" defaultValue={oldFee?.portId ?? ''} disabled={fixedIdentity('portId')} required>
                        <option value="">Chọn cảng</option>
                        {ports.map(port => <option key={port.portId} value={port.portId}>{port.portName}</option>)}
                      </select>
                    </Field>
                    <div className={styles.fieldPair}>
                      <Field htmlFor={id + 'trafficScope'} label="Tuyến *">
                        <select id={id + 'trafficScope'} name="trafficScope" defaultValue={oldFee?.trafficScope ?? ''} disabled={fixedIdentity('trafficScope')} required>
                          <option value="">Chọn tuyến</option>
                          {selectOptions(trafficLabels)}
                        </select>
                      </Field>
                      <Field htmlFor={id + 'passengerScope'} label="Đối tượng hành khách *">
                        <select id={id + 'passengerScope'} name="passengerScope" defaultValue={oldFee?.passengerScope ?? ''} disabled={fixedIdentity('passengerScope')} required>
                          <option value="">Chọn đối tượng</option>
                          {selectOptions(passengerLabels)}
                        </select>
                      </Field>
                    </div>
                    <Field htmlFor={id + 'chargeEvent'} label="Thời điểm thu *">
                      <select id={id + 'chargeEvent'} name="chargeEvent" defaultValue={oldFee?.chargeEvent ?? ''} disabled={fixedIdentity('chargeEvent')} required>
                        <option value="">Chọn thời điểm</option>
                        {selectOptions(eventLabels)}
                      </select>
                    </Field>
                  </>
                )}
              </section>

              <section className={styles.formSection}>
                <h3>{tax ? 'C. Thuế suất' : 'C. Mức thu'}</h3>
                {tax ? (
                  <Field
                    htmlFor={id + 'rate'}
                    label="Thuế suất (%) *"
                    error={amountError || undefined}
                    hint="Ví dụ: nhập 10 cho thuế suất 10%."
                  >
                    <input
                      id={id + 'rate'}
                      name="rate"
                      inputMode="decimal"
                      maxLength={8}
                      required
                      defaultValue={oldTax ? shiftDecimal(oldTax.rate, 2) : ''}
                    />
                  </Field>
                ) : (
                  <>
                    <div className={styles.fieldPair}>
                      <Field
                        htmlFor={id + 'amount'}
                        label="Số tiền mỗi hành khách *"
                        error={amountError || undefined}
                        hint="VND là số đồng nguyên; USD tối đa 4 chữ số thập phân."
                      >
                        <input
                          id={id + 'amount'}
                          name="amount"
                          inputMode="decimal"
                          maxLength={20}
                          required
                          defaultValue={oldFee?.amount ?? ''}
                        />
                      </Field>
                      <Field htmlFor={id + 'currencyCode'} label="Tiền tệ *">
                        <select id={id + 'currencyCode'} name="currencyCode" defaultValue={oldFee?.currencyCode ?? ''} required>
                          <option value="">Chọn tiền tệ</option>
                          <option value="VND">VND</option>
                          <option value="USD">USD</option>
                        </select>
                      </Field>
                    </div>
                    <Field htmlFor={id + 'vatIncluded'} label="Thuế VAT trong biểu phí *">
                      <select id={id + 'vatIncluded'} name="vatIncluded" defaultValue={oldFee ? String(oldFee.vatIncluded) : ''} required>
                        <option value="">Chọn</option>
                        <option value="true">Đã gồm VAT</option>
                        <option value="false">Chưa gồm VAT</option>
                      </select>
                    </Field>
                  </>
                )}
              </section>

              <section className={styles.formSection}>
                <h3>D. Thời hạn áp dụng</h3>
                <div className={styles.fieldPair}>
                  <Field
                    htmlFor={id + 'from'}
                    label="Hiệu lực từ *"
                    error={fromDateError || undefined}
                    hint="Định dạng dd/mm/yyyy."
                  >
                    <VietnameseDateInput
                      id={id + 'from'}
                      name="effectiveFrom"
                      required
                      defaultIso={replace ? '' : old?.effectiveFrom ?? ''}
                      onIsoChange={() => setFromDateError('')}
                    />
                  </Field>
                  <Field
                    htmlFor={id + 'to'}
                    label="Hết hiệu lực từ"
                    error={toDateError || undefined}
                    hint={effectiveToPreview ? `Không áp dụng từ ${formatDate(effectiveToPreview)}.` : 'Định dạng dd/mm/yyyy · Không áp dụng từ ngày này.'}
                  >
                    <VietnameseDateInput
                      id={id + 'to'}
                      name="effectiveTo"
                      defaultIso={replace ? '' : old?.effectiveTo ?? ''}
                      onIsoChange={iso => {
                        setEffectiveToPreview(iso)
                        setToDateError('')
                      }}
                    />
                  </Field>
                </div>
              </section>

              <section className={styles.formSection}>
                <h3>E. Căn cứ và nguồn tham chiếu</h3>
                {!tax && (
                  <Field htmlFor={id + 'sourceKind'} label="Loại căn cứ *">
                    <select
                      id={id + 'sourceKind'}
                      name="sourceKind"
                      value={sourceKind}
                      required
                      onChange={event => {
                        setSourceKind(event.target.value as Fee['sourceKind'])
                        setSourceUrlError('')
                      }}
                    >
                      {selectOptions(sourceLabels)}
                    </select>
                  </Field>
                )}
                <Field htmlFor={id + 'sourceRef'} label="Căn cứ tham chiếu *">
                  <input id={id + 'sourceRef'} name="sourceRef" maxLength={1500} required defaultValue={old?.sourceRef ?? ''} />
                </Field>
                <Field
                  htmlFor={id + 'sourceUrl'}
                  label={urlRequired ? 'URL nguồn tham chiếu *' : 'URL nguồn tham chiếu (không bắt buộc)'}
                  error={sourceUrlError || undefined}
                  hint={urlRequired
                    ? 'Bắt buộc đường dẫn HTTP/HTTPS tới văn bản công bố.'
                    : 'Không bắt buộc đối với hợp đồng hoặc quy ước nội bộ CASMS. Nếu nhập, cần đúng định dạng HTTP/HTTPS.'}
                >
                  <input
                    id={id + 'sourceUrl'}
                    name="sourceUrl"
                    type="url"
                    maxLength={1500}
                    required={urlRequired}
                    defaultValue={old?.sourceUrl ?? ''}
                    onChange={() => setSourceUrlError('')}
                  />
                </Field>
                <Field htmlFor={id + 'note'} label="Ghi chú phạm vi áp dụng *">
                  <textarea id={id + 'note'} name="applicabilityNote" maxLength={4000} required defaultValue={old?.applicabilityNote ?? ''} />
                </Field>
              </section>

              <section className={styles.formSection}>
                <h3>F. Trạng thái sử dụng</h3>
                <Field htmlFor={id + 'active'} label="Trạng thái kích hoạt">
                  <select id={id + 'active'} name="active" defaultValue={String(replace || (old?.active ?? true))}>
                    <option value="true">Đang kích hoạt</option>
                    <option value="false">Ngừng sử dụng</option>
                  </select>
                </Field>
              </section>
            </>
          )}
        </fieldset>
      </form>
    </Modal>
  )
}
