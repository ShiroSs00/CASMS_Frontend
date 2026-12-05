import { useSearchParams } from 'react-router'
import { useCallback, useMemo, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { planEvidence, frozenResource, evidenceText, evidenceNumber, evidenceRow, chargeText } from '../model/plan-evidence'
import { journeyTime } from '@/shared/lib/journey-time'
import styles from './PlanSnapshot.module.css'
import catalog from './PlanPackageCatalog.module.css'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel, RecordFacts, useFormChanges } from '@/shared/ui'
import { packageCoverage, packageIntents, planPackages, type Choice, type Selection } from '../api/plan-packages'
import { saleTermsApi, type CurrentSaleTerms } from '../api/sale-terms'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { formatMoney } from '../model/crm-v3-economics'
import { CrmReadFeedback } from './CrmEconomics'
import type { CrmRead } from '../api/crm-v3-api'
import { saleScopeLabels, type SaleScope } from '../model/crm-commercial-scope'
import v3 from './CrmV3.module.css'
import { invalidPackageChoices, packageSelectionState } from '../model/package-selection-state'
import { FarePackageDetailDrawer } from './FarePackageDetailDrawer'
import {
  DEFAULT_PAGE_SIZE,
  isOfferEligible,
  toggleOfferChoice,
} from '../model/batch04-pagination'
import {
  extractCabinCategoryOptions,
  filterSortAndPaginateCatalog,
  formatCabinCategory,
  formatPackagePrice,
  groupPackageBenefits,
  hasAnyPackageBenefits,
  resolveOfferDimensions,
  type CatalogBenefitFilter,
  type CatalogScopeFilter,
  type CatalogSortOption,
} from '../model/fare-package-catalog'

const PAGE_SIZE = DEFAULT_PAGE_SIZE

function PreliminaryPackageIntentPanel({
  cruiseId,
  editable,
  onSaved,
  refreshKey = '',
}: {
  cruiseId: string
  editable: boolean
  onSaved: () => void
  refreshKey?: string
}) {
  const access = useSessionAccess()
  const key = 'plan-package-intents:' + access.userId + ':' + access.status + ':' + cruiseId
  const intentQuery = useReadQuery(
    key + ':' + refreshKey,
    useCallback(signal => packageIntents(cruiseId, signal), [cruiseId]),
    key,
  )
  const [draftIds, setDraftIds] = useState<string[] | null>(null)
  const [draftRevision, setDraftRevision] = useState<number | null>(null)
  const [needsReadback, setNeedsReadback] = useState(false)
  const [search, setSearch] = useState('')
  const [onlySelected, setOnlySelected] = useState(false)
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)

  const data = intentQuery.data
  const savedIds = useMemo(
    () => (data?.intents ?? []).map(item => item.templateVersionId),
    [data],
  )
  const selectedIds = draftIds ?? savedIds
  const changedRevision = draftRevision != null && data?.revision !== draftRevision
  const hasChanges = draftIds !== null && (
    draftIds.length !== savedIds.length
    || draftIds.some(id => !savedIds.includes(id))
  )

  useFormChanges(hasChanges, busy)
  const templates = useMemo(() => {
    const kw = search.trim().toLowerCase()
    return (data?.eligibleTemplates ?? []).filter(tpl => {
      if (onlySelected && !selectedIds.includes(tpl.templateVersionId)) return false
      if (kw && !tpl.name.toLowerCase().includes(kw)) return false
      return true
    })
  }, [data, onlySelected, search, selectedIds])

  const totalPages = Math.max(1, Math.ceil(templates.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages - 1)
  const pageTemplates = templates.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE)

  function toggleTemplate(versionId: string) {
    if (!data || intentQuery.stale || busy || !editable) return
    if (draftRevision == null) setDraftRevision(data.revision)
    setDraftIds(prev => {
      const base = prev ?? savedIds
      return base.includes(versionId)
        ? base.filter(id => id !== versionId)
        : [...base, versionId]
    })
  }

  async function saveIntent() {
    if (!editable || !data || !draftIds || !hasChanges || lock.current || intentQuery.stale || needsReadback || changedRevision) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await packageIntents(cruiseId, undefined, {
        expectedRevision: data.revision,
        templateVersionIds: draftIds,
      })
      setDraftIds(null)
      setDraftRevision(null)
      intentQuery.retry()
      onSaved()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause) || cause instanceof ApiError && [403, 409, 412].includes(cause.status)) {
        setNeedsReadback(true)
        intentQuery.retry()
        setError('Đọc lại lựa chọn gói dự kiến trước khi lưu tiếp. Bản nháp của bạn vẫn được giữ.')
      } else {
        setError(cause instanceof Error ? cause.message : 'Chưa lưu được gói dự kiến. Bản nháp vẫn được giữ.')
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <Panel title="Gói dự kiến" className={styles.selectionPanel}>
      <p>
        Chọn các mẫu gói đã phát hành thuộc đúng tàu của chuyến để Quản lý dịch vụ đối chiếu dịch vụ bắt buộc.
        Bước này <strong>không yêu cầu</strong> tạo gói thương mại, bảng giá hay phê duyệt giá.
      </p>
      {intentQuery.loading && <Loading label="Đang tải mẫu gói dự kiến…" />}
      {(intentQuery.error || error) && (
        <Notice tone="error" title="Cần đối chiếu gói dự kiến">
          <p>{error || intentQuery.error?.message || 'Không tải được danh sách mẫu gói dự kiến.'}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={() => { setError(''); intentQuery.retry() }}>
            Tải lại mẫu gói
          </Button>
        </Notice>
      )}
      {(needsReadback || changedRevision) && <Notice tone="warning" title="Đối chiếu gói dự kiến đã lưu">
        <p>{data?.intents.length ? data.intents.map(item => item.name).join(', ') : 'Chưa xác minh được mẫu đã chọn.'}</p>
        <Button tone="secondary" size="compact" disabled={!data || intentQuery.stale || busy} onClick={() => {
          if (!data) return
          setDraftRevision(hasChanges ? data.revision : null)
          if (!hasChanges) setDraftIds(null)
          setNeedsReadback(false)
          setError('')
        }}>Đã đối chiếu, tiếp tục</Button>
      </Notice>}
      {data && !intentQuery.loading && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3, 12px)', alignItems: 'flex-end' }}>
            <Field htmlFor={`intent-search-${cruiseId}`} label="Tìm mẫu gói">
              <input
                id={`intent-search-${cruiseId}`}
                type="search"
                placeholder="Tên mẫu gói…"
                value={search}
                onChange={event => { setSearch(event.target.value); setPage(0) }}
              />
            </Field>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="checkbox"
                checked={onlySelected}
                onChange={event => { setOnlySelected(event.target.checked); setPage(0) }}
              />
              Chỉ hiện mẫu đã chọn ({selectedIds.length})
            </label>
          </div>
          {pageTemplates.length === 0 ? (
            <Empty title="Chưa có mẫu gói đã phát hành phù hợp với tàu này" />
          ) : (
            pageTemplates.map(tpl => {
              const checked = selectedIds.includes(tpl.templateVersionId)
              return (
                <article key={tpl.templateVersionId} className={styles.selectionItem}>
                  <div className={styles.selectionHeader}>
                    <label className={styles.selectionChoice}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!editable || busy || intentQuery.stale}
                        onChange={() => toggleTemplate(tpl.templateVersionId)}
                      />
                      <span>
                        <strong>{tpl.name}</strong>
                        <small>{tpl.cabinTypes.map(t => cabinTypeLabel(t)).join(' · ')}</small>
                      </span>
                    </label>
                    <Badge label={checked ? 'Đã chọn dự kiến' : 'Đã phát hành'} tone={checked ? 'success' : 'neutral'} />
                  </div>
                </article>
              )
            })
          )}
          {totalPages > 1 && (
            <div style={{ display: 'flex', gap: 'var(--space-2, 8px)', alignItems: 'center' }}>
              <span>{templates.length} mẫu gói · Trang {safePage + 1}/{totalPages}</span>
              <Button tone="secondary" size="compact" autoWidth disabled={safePage === 0} onClick={() => setPage(p => Math.max(0, p - 1))}>Trang trước</Button>
              <Button tone="secondary" size="compact" autoWidth disabled={safePage + 1 >= totalPages} onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}>Trang sau</Button>
            </div>
          )}
          <div className={styles.selectionActions}>
            {!hasChanges && !intentQuery.error && selectedIds.length > 0 && (
              <p role="status">Đã lưu {selectedIds.length} mẫu gói dự kiến cho chuyến.</p>
            )}
            {hasChanges && <p role="status">Lựa chọn gói dự kiến chưa được lưu.</p>}
            <Button
              autoWidth
              busy={busy}
              disabled={!editable || !hasChanges || busy || intentQuery.stale || changedRevision || needsReadback}
              onClick={() => void saveIntent()}
            >
              Lưu gói dự kiến
            </Button>
          </div>
        </>
      )}
    </Panel>
  )
}

export function PlanPackageSelection({ presentation='catalog', cruiseId, onSaved, preparation = false, onPackages, refreshKey = '', readOnly = false }: { presentation?:'catalog'|'crm'; cruiseId: string; onSaved: () => void; preparation?: boolean; onPackages?: () => void; refreshKey?: string; readOnly?: boolean }) {
  const [routeParams] = useSearchParams()
  const access = useSessionAccess()
  const editable = !readOnly && access.roles.includes('CRUISE_MANAGER') && access.canDo('CRUISE_UPDATE_DRAFT')
  const query = useReadQuery('plan-package-selection:' + access.userId + ':' + access.status + ':' + cruiseId + ':' + refreshKey, useCallback(signal => planPackages(cruiseId, signal), [cruiseId]))
  const terms = useReadQuery('plan-package-terms:' + access.userId + ':' + cruiseId + ':' + refreshKey, useCallback(signal => saleTermsApi.readCurrent(cruiseId, signal), [cruiseId]))
  const [draft, setDraft] = useState<Choice[] | null>(null)
  const [offerSearch, setOfferSearch] = useState('')
  const [scopeFilter, setScopeFilter] = useState<CatalogScopeFilter>('ALL')
  const [cabinFilter, setCabinFilter] = useState('ALL')
  const [benefitFilter, setBenefitFilter] = useState<CatalogBenefitFilter>('ALL')
  const [sortBy, setSortBy] = useState<CatalogSortOption>('DEFAULT')
  const [offerPage, setOfferPage] = useState(0)
  const [activeDetailOfferId, setActiveDetailOfferId] = useState<string | null>(routeParams.get('offerId'))
  const [error, setError] = useState('')
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const data = query.data
  const selected = useMemo(() => draft ?? data?.selections ?? [], [draft, data])
  const invalidChoices = data ? invalidPackageChoices(data, selected) : []
  const selectionState = data ? packageSelectionState(data, selected) : null
  const hasChanges = draft !== null && Boolean(data) && (draft.length !== data!.selections.length
    || draft.some(choice => !data!.selections.some(saved => saved.offerId === choice.offerId && saved.priceRevisionId === choice.priceRevisionId)))

  useFormChanges(hasChanges, busy)
  const cabinOptions = useMemo(() => extractCabinCategoryOptions(data?.offers ?? []), [data])
  const showBenefitFilter = useMemo(() => hasAnyPackageBenefits(data?.offers ?? []), [data])

  const {
    visibleOffers,
    totalFiltered: filteredOffersCount,
    totalPages: offerTotalPages,
    safePage: safeOfferPage,
    startIndex: offerStartIndex,
    hiddenSelectedChoices,
  } = useMemo(
    () => filterSortAndPaginateCatalog(data?.offers ?? [], {
      search: offerSearch,
      scope: scopeFilter,
      cabinCategory: cabinFilter,
      benefitCategory: benefitFilter,
      sortBy,
      selected,
      page: offerPage,
      pageSize: PAGE_SIZE,
    }),
    [data, offerSearch, scopeFilter, cabinFilter, benefitFilter, sortBy, selected, offerPage],
  )
  const totalOffers = data?.offers.length ?? 0
  const readyOffersCount = useMemo(() => (data?.offers ?? []).filter(isOfferEligible).length, [data])
  const needsResolutionCount = Math.max(0, totalOffers - readyOffersCount)
  const hasOfferFilters = Boolean(
    offerSearch.trim()
    || scopeFilter !== 'ALL'
    || cabinFilter !== 'ALL'
    || benefitFilter !== 'ALL'
    || sortBy !== 'DEFAULT',
  )

  const activeDetailCandidate = useMemo(
    () => (activeDetailOfferId ? (data?.offers ?? []).find(c => c.product.offer.id === activeDetailOfferId) ?? null : null),
    [activeDetailOfferId, data],
  )

  function clearCatalogFilters() {
    setOfferSearch('')
    setScopeFilter('ALL')
    setCabinFilter('ALL')
    setBenefitFilter('ALL')
    setSortBy('DEFAULT')
    setOfferPage(0)
  }

  function updateOfferSelection(offerId: string, eligiblePriceRevisionId: string | null, checked: boolean) {
    setSaveSuccess(false)
    setError('')
    setDraft(toggleOfferChoice(selected, offerId, eligiblePriceRevisionId, checked))
  }

  function updateOfferToCurrentPrice(offerId: string, currentPriceId: string) {
    setSaveSuccess(false)
    setError('')
    setDraft(selected.map(item => (item.offerId === offerId ? { offerId, priceRevisionId: currentPriceId } : item)))
  }

  async function save() {
    if (!editable || !data || !draft || lock.current || query.loading || query.refreshing || query.error || invalidChoices.length) return
    lock.current = true
    setBusy(true)
    setError('')
    setSaveSuccess(false)
    try {
      await planPackages(cruiseId, undefined, { expectedSelectionRevision: data.selectionRevision, selections: draft })
      setDraft(null)
      setSaveSuccess(true)
      query.retry()
      onSaved()
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'STALE_REVISION') {
        setError('Danh sách lựa chọn gói đã thay đổi trên máy chủ. Tải lại danh sách trước khi lưu; bản nháp của bạn vẫn được giữ nguyên.')
      } else {
        setError('Chưa xác nhận được lựa chọn. Bản nháp vẫn được giữ nguyên — kiểm tra lại hoặc tải lại danh sách trước khi gửi lại.')
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return <>
    <PreliminaryPackageIntentPanel cruiseId={cruiseId} editable={editable} onSaved={onSaved} refreshKey={refreshKey} />
    <Panel title="Gói và giá đã chuẩn bị" className={styles.selectionPanel}>
      <div className={catalog.catalogIntro}>
        <div className={catalog.catalogIntroCopy}>
          {!query.loading && !query.error && selectionState && (
            <strong>{selectionState.title}</strong>
          )}
          <p>
            Đối chiếu quyền lợi và chọn gói cùng phiên bản giá để đưa vào hồ sơ xét duyệt.
          </p>
        </div>
        {onPackages && Boolean(data?.offers.length) && (
          <Button tone="secondary" size="compact" autoWidth onClick={onPackages}>
            Xem gói của chuyến
          </Button>
        )}
      </div>

      {query.loading && <Loading label="Đang tải danh mục gói thương mại…" />}
      {(query.error || error) && (
        <Notice tone="error" title="Cần đối chiếu lựa chọn gói">
          <p>{error || 'Không tải được danh mục gói du thuyền.'}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={() => { setError(''); query.retry() }}>
            Tải lại danh mục gói
          </Button>
        </Notice>
      )}

      {totalOffers > 0 && (
        <section className={catalog.toolbar} aria-label="Tìm kiếm và lọc gói vé thương mại">
          <div className={catalog.toolbarRow}>
            <Field htmlFor={`offer-search-${cruiseId}`} label="Tìm gói thương mại">
              <input
                id={`offer-search-${cruiseId}`}
                type="search"
                placeholder="Tên gói, hạng cabin hoặc quyền lợi…"
                value={offerSearch}
                onChange={event => { setOfferSearch(event.target.value); setOfferPage(0) }}
              />
            </Field>
            <Field htmlFor={`offer-cabin-${cruiseId}`} label="Hạng cabin">
              <select
                id={`offer-cabin-${cruiseId}`}
                value={cabinFilter}
                onChange={event => { setCabinFilter(event.target.value); setOfferPage(0) }}
              >
                <option value="ALL">Tất cả hạng cabin ({totalOffers})</option>
                {cabinOptions.map(option => (
                  <option key={option.value} value={option.value}>
                    {option.label} ({option.count})
                  </option>
                ))}
              </select>
            </Field>
            {showBenefitFilter && (
              <Field htmlFor={`offer-benefit-${cruiseId}`} label="Nhóm quyền lợi">
                <select
                  id={`offer-benefit-${cruiseId}`}
                  value={benefitFilter}
                  onChange={event => { setBenefitFilter(event.target.value as CatalogBenefitFilter); setOfferPage(0) }}
                >
                  <option value="ALL">Tất cả quyền lợi</option>
                  <option value="SERVICE">Có dịch vụ trên tàu</option>
                  <option value="ACTIVITY">Có hoạt động trên tàu</option>
                  <option value="EXCURSION">Có tour tham quan bờ</option>
                </select>
              </Field>
            )}
            <Field htmlFor={`offer-sort-${cruiseId}`} label="Sắp xếp">
              <select
                id={`offer-sort-${cruiseId}`}
                value={sortBy}
                onChange={event => { setSortBy(event.target.value as CatalogSortOption); setOfferPage(0) }}
              >
                <option value="DEFAULT">Mặc định</option>
                <option value="PRICE_ASC">Giá bán: Thấp đến cao</option>
                <option value="PRICE_DESC">Giá bán: Cao đến thấp</option>
                <option value="NAME_ASC">Tên gói: A → Z</option>
              </select>
            </Field>
          </div>

          <div className={catalog.scopeBar}>
            <div className={catalog.scopePills} role="group" aria-label="Lọc theo khả năng thêm vào chuyến">
              <Button size="compact" autoWidth tone={scopeFilter === 'ALL' ? 'primary' : 'secondary'} onClick={() => { setScopeFilter('ALL'); setOfferPage(0) }}>
                Tất cả ({totalOffers})
              </Button>
              <Button size="compact" autoWidth tone={scopeFilter === 'READY' ? 'primary' : 'secondary'} onClick={() => { setScopeFilter('READY'); setOfferPage(0) }}>
                Có thể thêm vào chuyến ({readyOffersCount})
              </Button>
              <Button size="compact" autoWidth tone={scopeFilter === 'SELECTED' ? 'primary' : 'secondary'} onClick={() => { setScopeFilter('SELECTED'); setOfferPage(0) }}>
                Đã thêm vào chuyến ({selected.length})
              </Button>
              {needsResolutionCount > 0 && (
                <Button size="compact" autoWidth tone={scopeFilter === 'NEEDS_RESOLUTION' ? 'primary' : 'secondary'} onClick={() => { setScopeFilter('NEEDS_RESOLUTION'); setOfferPage(0) }}>
                  Cần hoàn thiện ({needsResolutionCount})
                </Button>
              )}
              {hasOfferFilters && (
                <Button size="compact" autoWidth tone="text" onClick={clearCatalogFilters}>
                  Xóa bộ lọc
                </Button>
              )}
            </div>
            <span className={catalog.resultMeta} role="status">
              {filteredOffersCount === 0
                ? `0 / ${totalOffers} gói khớp bộ lọc`
                : `Hiển thị ${offerStartIndex + 1}–${offerStartIndex + visibleOffers.length} / ${filteredOffersCount} gói${hasOfferFilters ? ` (tổng ${totalOffers})` : ''}`}
            </span>
          </div>

          {hiddenSelectedChoices.length > 0 && (
            <div className={catalog.hiddenSelectionBanner}>
              <strong>Đã thêm vào chuyến (ở trang hoặc bộ lọc khác — {hiddenSelectedChoices.length}):</strong>
              {hiddenSelectedChoices.map(choice => {
                const matched = data?.offers.find(c => c.product.offer.id === choice.offerId)
                const label = matched
                  ? `${matched.product.template.version.name} · ${formatCabinCategory(matched.product.offer.logicalCategory, matched.product.offer.proposedCabinType)}`
                  : 'Gói không còn trong danh mục'
                return (
                  <span key={choice.offerId} className={catalog.selectionChip}>
                    <span>{label}</span>
                    {editable && (
                      <Button
                        tone="text"
                        size="compact"
                        autoWidth
                        disabled={busy || query.loading || query.refreshing}
                        onClick={() => updateOfferSelection(choice.offerId, null, false)}
                      >
                        Bỏ khỏi chuyến
                      </Button>
                    )}
                  </span>
                )
              })}
            </div>
          )}
        </section>
      )}

      {data && !query.loading && !query.error && totalOffers === 0 && (
        <Empty title="Chưa có gói và giá đã chuẩn bị cho chuyến này" />
      )}

      {data && !query.loading && !query.error && totalOffers > 0 && visibleOffers.length === 0 && (
        <Empty title="Không tìm thấy gói thương mại khớp bộ lọc">
          <p>Các gói đã thêm vào chuyến ({selected.length}) vẫn được giữ nguyên trong bản nháp.</p>
          <Button tone="secondary" size="compact" autoWidth onClick={clearCatalogFilters}>
            Xóa bộ lọc
          </Button>
        </Empty>
      )}

      {presentation==='crm'&&visibleOffers.length>0&&<DataTable label="Gói và giá chuẩn bị cho hồ sơ" headers={['Gói du thuyền','Hạng cabin','Quyền lợi','Phiên bản giá','Giá/người','Lựa chọn']} numericColumns={[4]}>
        {visibleOffers.map(candidate=>{const {product,eligiblePriceRevisionId}=candidate,id=product.offer.id,d=resolveOfferDimensions(candidate,selected);const disabled=!editable||busy||query.loading||query.refreshing||Boolean(query.error);return <tr key={id}>
          <th scope="row">{product.template.version.name}<span className={catalog.tableMeta}>Mẫu phiên bản {product.template.version.versionNumber}</span></th>
          <td>{formatCabinCategory(product.offer.logicalCategory,product.offer.proposedCabinType)}</td>
          <td><Button tone="text" size="compact" onClick={()=>setActiveDetailOfferId(id)}>{product.template.benefits.length} quyền lợi · Xem chi tiết</Button></td>
          <td>{d.activePrice?`Phiên bản ${d.activePrice.revisionNumber}`:'Chưa có giá hợp lệ'}<span className={catalog.tableMeta}>{d.selection.label}</span>{d.staleSelection&&d.canSelect&&eligiblePriceRevisionId&&<Button tone="text" size="compact" disabled={disabled} onClick={()=>updateOfferToCurrentPrice(id,eligiblePriceRevisionId)}>Cập nhật phiên bản giá đủ điều kiện</Button>}{d.blockers.length>0&&<ul className={catalog.tableReasons}>{d.blockers.map(reason=><li key={reason}>{reason}</li>)}</ul>}</td>
          <td>{d.activePrice?formatPackagePrice(d.activePrice):'—'}</td>
          <td><Button tone="secondary" size="compact" aria-pressed={d.isSelected} disabled={disabled||!d.isSelected&&!d.canSelect} onClick={()=>updateOfferSelection(id,eligiblePriceRevisionId,!d.isSelected)}>{d.isSelected?'Bỏ khỏi hồ sơ':'Chọn vào hồ sơ'}</Button></td>
        </tr>})}
      </DataTable>}
      {presentation!=='crm'&&visibleOffers.length > 0 && (
        <div className={catalog.catalogGrid}>
          {visibleOffers.map(candidate => {
            const { product, eligiblePriceRevisionId } = candidate
            const id = product.offer.id
            const dimensions = resolveOfferDimensions(candidate, selected)
            const benefitGroups = groupPackageBenefits(product)
            const previewBenefits = benefitGroups
              .filter(group => group.inclusion !== 'NOT_INCLUDED')
              .flatMap(group => group.items.map(item => ({ ...item, groupTitle: group.title })))
            const totalBenefits = product.template.benefits.length
            const cabinLabel = formatCabinCategory(
              product.offer.logicalCategory,
              product.offer.proposedCabinType,
            )
            const actionDisabled =
              !editable || busy || query.loading || query.refreshing || Boolean(query.error)

            return (
              <article
                key={id}
                aria-label={`${product.template.version.name} — ${cabinLabel}`}
                className={[
                  catalog.productCard,
                  dimensions.isSelected ? catalog.productCardSelected : '',
                  !dimensions.canSelect && !dimensions.isSelected ? catalog.productCardBlocked : '',
                ].filter(Boolean).join(' ')}
              >
                <div className={catalog.cardBody}>
                  {/* Product Identity */}
                  <div className={catalog.cardTopMeta}>
                    <span className={catalog.cabinPill}>{cabinLabel}</span>
                    <Badge label={dimensions.selection.label} tone={dimensions.selection.tone} />
                  </div>

                  <div className={catalog.identityBlock}>
                    <h3 className={catalog.packageTitle}>{product.template.version.name}</h3>
                    {product.template.version.description && (
                      <p className={catalog.packageDescription}>{product.template.version.description}</p>
                    )}
                  </div>

                  {/* Commercial Value */}
                  <div className={catalog.commercialBand}>
                    <div>
                      {dimensions.activePrice ? (
                        <div className={catalog.priceDisplay}>
                          <span className={catalog.priceAmount}>
                            {formatPackagePrice(dimensions.activePrice)}
                          </span>
                          <span className={catalog.priceUnit}>/ khách</span>
                        </div>
                      ) : (
                        <span className={catalog.priceMissing}>Chưa có giá bán được duyệt</span>
                      )}
                    </div>
                    <div className={catalog.priceMeta}>
                      {dimensions.activePrice ? (
                        <span>Phiên bản giá #{dimensions.activePrice.revisionNumber}</span>
                      ) : (
                        <span>Chưa có phiên bản giá áp dụng</span>
                      )}
                      <span>Mẫu v{product.template.version.versionNumber}</span>
                    </div>
                  </div>

                  {/* Independent Lifecycle & Price Approval Dimensions */}
                  <div className={catalog.dimensionStrip} aria-label="Vòng đời thương mại và trạng thái giá">
                    <span className={catalog.dimensionItem}>
                      <strong>Trạng thái gói:</strong> {dimensions.lifecycle.label}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={catalog.dimensionItem}>
                      <strong>Giá bán:</strong> {dimensions.pricing.label}
                    </span>
                  </div>

                  {/* Guest Value Preview */}
                  <div className={catalog.guestValueBox}>
                    <div className={catalog.guestValueHeader}>
                      <span>Quyền lợi hành khách</span>
                      <span>
                        {totalBenefits > 0
                          ? benefitGroups.map(g => `${g.title} (${g.items.length})`).join(' · ')
                          : 'Chưa khai báo quyền lợi'}
                      </span>
                    </div>
                    {previewBenefits.length > 0 ? (
                      <ul className={catalog.benefitPreviewList}>
                        {previewBenefits.slice(0, 3).map(item => (
                          <li key={item.id} className={catalog.benefitPreviewItem}>
                            <span>
                              {item.resourceName}
                              {item.quantityLabel ? ` (${item.quantityLabel})` : ''}
                            </span>
                            <span className={catalog.benefitPreviewTag}>{item.groupTitle}</span>
                          </li>
                        ))}
                        {previewBenefits.length > 3 && (
                          <li className={catalog.emptyBenefitsHint}>
                            +{previewBenefits.length - 3} quyền lợi khác — mở chi tiết để xem đầy đủ.
                          </li>
                        )}
                      </ul>
                    ) : (
                      <p className={catalog.emptyBenefitsHint}>
                        Phiên bản gói này chưa có danh sách quyền lợi từ máy chủ.
                      </p>
                    )}
                  </div>

                  {/* Specific Resolution Guidance (only when blocked) */}
                  {dimensions.blockers.length > 0 && (
                    <div className={catalog.resolutionBox} role="note">
                      <strong>Cần hoàn thiện trước khi thêm vào chuyến</strong>
                      <ul>
                        {dimensions.blockers.map(message => (
                          <li key={message}>{message}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {/* Card Footer Actions */}
                <div className={catalog.cardFooter}>
                  <Button
                    tone="text"
                    size="compact"
                    autoWidth
                    onClick={() => setActiveDetailOfferId(id)}
                  >
                    Xem chi tiết gói
                  </Button>
                  <div className={catalog.cardActionGroup}>
                    {dimensions.staleSelection && dimensions.canSelect && dimensions.currentApprovedPrice && (
                      <Button
                        tone="secondary"
                        size="compact"
                        autoWidth
                        disabled={actionDisabled}
                        onClick={() => updateOfferToCurrentPrice(id, dimensions.currentApprovedPrice!.id)}
                      >
                        Cập nhật giá: {formatPackagePrice(dimensions.currentApprovedPrice)}
                      </Button>
                    )}
                    {dimensions.isSelected ? (
                      <Button
                        tone="secondary"
                        size="compact"
                        autoWidth
                        aria-pressed="true"
                        disabled={actionDisabled}
                        onClick={() => updateOfferSelection(id, eligiblePriceRevisionId, false)}
                      >
                        Bỏ khỏi chuyến
                      </Button>
                    ) : (
                      <Button
                        tone="primary"
                        size="compact"
                        autoWidth
                        aria-pressed="false"
                        disabled={actionDisabled || !dimensions.canSelect}
                        onClick={() => updateOfferSelection(id, eligiblePriceRevisionId, true)}
                      >
                        Thêm vào chuyến
                      </Button>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {data && !query.loading && !query.error && selected.filter(choice => !data.offers.some(candidate => candidate.product.offer.id === choice.offerId)).map(choice => (
        <Notice key={choice.offerId} tone="warning" title="Gói đã chọn không còn trong danh mục khả dụng">
          <Button
            tone="secondary"
            size="compact"
            autoWidth
            disabled={!editable || busy || query.loading || query.refreshing || Boolean(query.error)}
            onClick={() => setDraft(selected.filter(item => item.offerId !== choice.offerId))}
          >
            Bỏ gói khỏi hồ sơ
          </Button>
        </Notice>
      ))}

      {offerTotalPages > 1 && (
        <nav className={catalog.paginationBar} aria-label="Phân trang danh mục gói thương mại">
          <span>
            {filteredOffersCount} gói thương mại · Trang {safeOfferPage + 1}/{offerTotalPages}
          </span>
          <div className={catalog.cardActionGroup}>
            <Button tone="secondary" size="compact" autoWidth disabled={safeOfferPage === 0} onClick={() => setOfferPage(p => Math.max(0, p - 1))}>
              Trang trước
            </Button>
            <Button tone="secondary" size="compact" autoWidth disabled={safeOfferPage + 1 >= offerTotalPages} onClick={() => setOfferPage(p => Math.min(offerTotalPages - 1, p + 1))}>
              Trang sau
            </Button>
          </div>
        </nav>
      )}

      {/* Sticky Selection Summary */}
      {((data?.offers.length ?? 0) > 0 || selected.length > 0) && (
        <aside className={catalog.stickySummary} aria-label="Gói được chọn vào hồ sơ">
          <div className={catalog.stickySummaryInfo}>
            <Badge
              label={`Đã thêm: ${selected.length} gói`}
              tone={selected.length > 0 ? 'success' : 'neutral'}
            />
            {hasChanges && <Badge label="Có thay đổi chưa lưu" tone="warning" />}
            {saveSuccess && !hasChanges && (
              <p role="status">Đã lưu lựa chọn {selected.length} gói vé thương mại vào hồ sơ.</p>
            )}
            {!saveSuccess && !hasChanges && !query.loading && !query.error && !invalidChoices.length && selected.length > 0 && (
              <p role="status">Lựa chọn {selected.length} gói đang được lưu trong hồ sơ.</p>
            )}
            {hasChanges && (
              <p role="status">Bạn có thay đổi chưa lưu ({selected.length} gói đã chọn).</p>
            )}
            {invalidChoices.length > 0 && (
              <p role="alert">Có {invalidChoices.length} gói cần cập nhật giá hoặc bỏ chọn trước khi lưu.</p>
            )}
          </div>
          <div className={catalog.stickySummaryActions}>
            {hasChanges && (
              <Button
                tone="secondary"
                size="compact"
                autoWidth
                disabled={busy}
                onClick={() => {
                  setDraft(null)
                  setError('')
                  setSaveSuccess(false)
                }}
              >
                Khôi phục lựa chọn đã lưu
              </Button>
            )}
            <Button
              autoWidth
              busy={busy}
              disabled={!editable || !hasChanges || busy || query.loading || query.refreshing || Boolean(query.error) || invalidChoices.length > 0}
              onClick={() => void save()}
            >
              Lưu lựa chọn gói
            </Button>
          </div>
        </aside>
      )}

      {/* Right-Side Package Detail Drawer */}
      {activeDetailCandidate && (
        <FarePackageDetailDrawer
          candidate={activeDetailCandidate}
          dimensions={resolveOfferDimensions(activeDetailCandidate, selected)}
          editable={editable}
          busy={busy || query.loading || query.refreshing || Boolean(query.error)}
          onToggleSelect={nextSelected =>
            updateOfferSelection(
              activeDetailCandidate.product.offer.id,
              activeDetailCandidate.eligiblePriceRevisionId,
              nextSelected,
            )
          }
          onUseCurrentPrice={() => {
            const currentId = activeDetailCandidate.eligiblePriceRevisionId
            if (currentId) {
              updateOfferToCurrentPrice(activeDetailCandidate.product.offer.id, currentId)
            }
          }}
          onClose={() => setActiveDetailOfferId(null)}
        />
      )}

      {/* Taxes and Port Fees — kept strictly separate from FarePackage cards */}
      <section className={styles.selectionTerms} aria-label="Thuế và phí cảng">
        <header><div>
          <h3>Thuế và phí cảng</h3>
          {preparation && <p>Dữ liệu từ danh mục dùng chung, chốt cùng hồ sơ chuyến.</p>}
        </div></header>
        {(terms.loading || terms.refreshing) && <Loading label="Đang kiểm tra thuế và phí cảng…" />}
        {terms.error && <Notice tone="error" title="Chưa xác định được cấu hình thuế và phí cảng">
          <Button tone="secondary" onClick={terms.retry}>Tải lại thuế và phí cảng</Button>
        </Notice>}
        {!terms.loading && !terms.error && terms.data && <CurrentPlanTerms data={terms.data}/>}
      </section>
    </Panel>
  </>
}

const termsLabels = { READY: 'Đủ dữ liệu cấu hình', MISSING: 'Thiếu cấu hình', APPROVED: 'Đã được chốt theo hồ sơ' } as const
const passageLabels = { ARRIVAL: 'Đến cảng', DEPARTURE: 'Rời cảng' } as const
const effectiveDate = (value: string) => value.split('-').reverse().join('/')
const catalogAmount = (value: number | null, currency: string) => value === null ? 'Chưa đủ dữ liệu'
  : `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 }).format(value)} ${currency}`

function CurrentPlanTerms({ data }: { data: CurrentSaleTerms }) {
  const resolution = data.catalog
  return <>
    <Badge label={termsLabels[data.status]} tone={data.status === 'APPROVED' ? 'success' : data.status === 'MISSING' ? 'warning' : 'info'}/>
    <p>{data.status === 'READY' ? 'Đã đủ dữ liệu cấu hình. Hồ sơ chuyến vẫn cần được phê duyệt.'
      : data.status === 'APPROVED' ? 'Thuế và phí cảng đã được chốt theo hồ sơ được phê duyệt.'
        : 'Thiếu cấu hình thuế hoặc phí cảng. Đối chiếu các lý do cần bổ sung bên dưới.'}</p>
    {resolution ? <>
      <RecordFacts entries={[
        ['Phạm vi hành trình', resolution.trafficScope === 'DOMESTIC' ? 'Nội địa' : 'Quốc tế'],
        ['Đối tượng hành khách', resolution.passengerScope === 'CRUISE_PASSENGER' ? 'Khách du thuyền' : 'Khách du lịch qua cảng'],
        ['Đơn vị tiền tệ', resolution.currency],
        ['Thuế suất', resolution.tax === null ? 'Chưa có dữ liệu thuế suất'
          : new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 8 }).format(resolution.tax.data.rate)],
        ['Tổng phí cảng mỗi khách', resolution.totalFeePerPassenger === null
          ? 'Chưa đủ dữ liệu tính tổng' : catalogAmount(resolution.totalFeePerPassenger, resolution.currency)],
        ['Số lượt cảng có biểu phí', resolution.fees.length],
      ]}/>
      <details>
        <summary>Các lượt cảng có biểu phí ({resolution.fees.length})</summary>
        {resolution.fees.length ? <ol>{resolution.fees.map((line, index) => <li key={`${line.stopId ?? 'boundary'}:${line.portId}:${line.event}:${line.effectiveOn}:${index}`}>
          <strong>Lượt {index + 1}: {line.portName} ({line.portCode}) · {passageLabels[line.event]}</strong>
          <p>Ngày áp dụng: {effectiveDate(line.effectiveOn)} · {line.tariff.data.nameVi}</p>
          <p>Biểu phí: {catalogAmount(line.tariff.data.amount, line.tariff.data.currencyCode)}
            {' · '}Thuế: {catalogAmount(line.feeTaxAmount, line.tariff.data.currencyCode)}
            {' · '}Phải trả: {catalogAmount(line.payableAmount, line.tariff.data.currencyCode)}</p>
        </li>)}</ol> : <p>Chưa có dòng phí cảng trong bản này.</p>}
      </details>
      {resolution.blockers.length > 0 && <div className={styles.selectionBlockers}>
        <strong>Cấu hình cần bổ sung ({resolution.blockers.length})</strong>
        <ul>{resolution.blockers.map((blocker, index) => <li key={`${blocker.code}:${index}`}>
          <p>{blocker.reason}</p>
          <p>{blocker.portName || blocker.portCode
            ? `${blocker.portName ?? 'Chưa có tên cảng'}${blocker.portCode ? ` (${blocker.portCode})` : ''}`
            : 'Phạm vi chung của hành trình'}
            {' · '}{blocker.event ? passageLabels[blocker.event] : 'Không gắn với một lượt cảng'}
            {' · '}Ngày hiệu lực: {effectiveDate(blocker.effectiveOn)}</p>
        </li>)}</ul>
      </div>}
      {data.status === 'MISSING' && resolution.blockers.length === 0 && <p>Bản này chưa có chi tiết lý do thiếu cấu hình.</p>}
    </> : <>
      <p>Chưa có chi tiết catalog trong bản này.</p>
      <p>Đơn vị tiền tệ: {data.currency}</p>
    </>}
  </>
}

export function CrmCommercialPackages({ cruiseId, scope, query, terms, refreshKey, readOnly, onSaved }: {
  cruiseId: string; scope: SaleScope; query: CrmRead<Selection>; terms: CrmRead<CurrentSaleTerms>
  refreshKey: string; readOnly: boolean; onSaved: () => void
}) {
  const access = useSessionAccess()
  const editable = !readOnly && access.canDo('CRUISE_UPDATE_DRAFT')
  const cabinOnly = scope === 'CABIN_ONLY'
  const [fareEditorVersion, setFareEditorVersion] = useState(0)
  const coverageKey = `crm-package-coverage:${cruiseId}`
  const coverage = useReadQuery(`${coverageKey}:${refreshKey}:${cabinOnly}`, useCallback(signal => cabinOnly ? Promise.resolve(null) : packageCoverage(cruiseId, signal), [cruiseId, cabinOnly]), coverageKey)
  return <>
    {cabinOnly && <CrmClearFareSelection cruiseId={cruiseId} query={query} editable={editable} onChanged={onSaved}
      onCleared={() => setFareEditorVersion(version => version + 1)}/>}
    <div hidden={cabinOnly} className={v3.section}>
    <PreliminaryPackageIntentPanel cruiseId={cruiseId} editable={editable && !cabinOnly} onSaved={()=>{coverage.retry(); onSaved()}} refreshKey={refreshKey} />
    <section className={v3.section} aria-label="Quyền lợi cần chuẩn bị">
      <h2>Quyền lợi cần chuẩn bị</h2>
      <CrmReadFeedback query={coverage} label="đối chiếu quyền lợi gói" />
      {coverage.data && <>
        <p>{coverage.data.summary.plannedCount}/{coverage.data.summary.requiredCount} dịch vụ bắt buộc đã có trong chương trình</p>
        {coverage.data.requiredItems.some(row => row.status !== 'PLANNED') && <ul>
          {coverage.data.requiredItems.filter(row => row.status !== 'PLANNED').map(row =>
            <li key={row.serviceId}>{row.serviceName} · {row.status === 'MISSING' ? 'Chưa chuẩn bị' : 'Cần rà soát'}</li>)}
        </ul>}
      </>}
    </section>
    <CrmOfficialPackageSelection key={fareEditorVersion} cruiseId={cruiseId} query={query} editable={editable && !cabinOnly} onSaved={onSaved} />
    </div>
    <PlanTermsReference terms={terms} />
  </>
}

function CrmClearFareSelection({ cruiseId, query, editable, onChanged, onCleared }: {
  cruiseId: string; query: CrmRead<Selection>; editable: boolean; onChanged: () => void; onCleared: () => void
}) {
  const [confirmRevision, setConfirmRevision] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const data = query.data
  const count = data?.selections.length
  const canClear = editable && !query.stale && count != null && count > 0 && !busy
  const canConfirm = canClear && confirmRevision === data?.selectionRevision

  async function clear() {
    if (!canConfirm || confirmRevision == null || lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const saved = await planPackages(cruiseId, undefined, { expectedSelectionRevision: confirmRevision, selections: [] })
      const verified = await planPackages(cruiseId)
      if (verified.selectionRevision < saved.selectionRevision || verified.selections.length > 0) {
        throw new ApiError('Chưa xác nhận được lựa chọn gói đã rỗng. Đối chiếu danh sách hiện hành.', 502)
      }
      onCleared()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa bỏ được lựa chọn gói chính thức.')
    } finally {
      query.retry()
      onChanged()
      setConfirmRevision(null)
      setBusy(false)
      lock.current = false
    }
  }

  return <section className={v3.section} aria-label="Lựa chọn gói chính thức">
    <CrmReadFeedback query={query} label="lựa chọn gói đã lưu" />
    {error && <Notice title="Chưa xác nhận thao tác bỏ gói" tone="error">
      <p>{error}</p><Button size="compact" tone="secondary" onClick={query.retry}>Đối chiếu danh sách</Button>
    </Notice>}
    {data && count === 0 && !query.stale && <p>Đã xác minh chuyến không còn lựa chọn gói chính thức.</p>}
    {count != null && count > 0 && <Notice title="Cần bỏ lựa chọn gói chính thức" tone="warning">
      <p>Chuyến đang chọn {count} gói. Bỏ các lựa chọn này trước khi trình phương án bán phòng độc lập.</p>
      {editable && <Button tone="secondary" disabled={!canClear} onClick={() => setConfirmRevision(data?.selectionRevision ?? null)}>Bỏ lựa chọn gói</Button>}
    </Notice>}
    {confirmRevision != null && <Modal title="Bỏ lựa chọn gói chính thức?" busy={busy} onClose={() => setConfirmRevision(null)} footer={<>
      <Button tone="secondary" disabled={busy} onClick={() => setConfirmRevision(null)}>Quay lại</Button>
      <Button busy={busy} disabled={!canConfirm} onClick={() => void clear()}>Xác nhận bỏ gói</Button>
    </>}>
      <p>Thao tác bỏ toàn bộ lựa chọn gói chính thức của chuyến. Mẫu gói dự kiến, offer và chương trình tiếp tục được lưu.</p>
      {!busy && !canConfirm && <p>Danh sách đã thay đổi. Đóng hộp thoại để đối chiếu lựa chọn hiện hành.</p>}
    </Modal>}
  </section>
}

function CrmOfficialPackageSelection({ cruiseId, query, editable, onSaved }: {
  cruiseId: string; query: ReturnType<typeof useReadQuery<Selection>>; editable: boolean; onSaved: () => void
}) {
  const [draft, setDraft] = useState<{ revision: number; choices: Choice[] } | null>(null)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const lock = useRef(false)
  const data = query.data
  const chosen = draft?.choices ?? data?.selections ?? []
  const changed = Boolean(draft && data && (chosen.length !== data.selections.length || chosen.some(choice =>
    !data.selections.some(row => row.offerId === choice.offerId && row.priceRevisionId === choice.priceRevisionId))))
  const staleRevision = Boolean(draft && data && draft.revision !== data.selectionRevision)
  const invalid = chosen.some(choice => !data?.offers.some(row => row.product.offer.id === choice.offerId
    && row.planEligibility.eligible && row.eligiblePriceRevisionId === choice.priceRevisionId))
  const writable = editable && !busy && !query.stale && Boolean(data)
  const missingOffers = chosen.filter(choice => !data?.offers.some(row => row.product.offer.id === choice.offerId))
  const filtered = (data?.offers ?? []).filter(row => row.product.template.version.name.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')))
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount - 1)
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
  useFormChanges(Boolean(draft && (!data || changed)), busy)

  function update(offerId: string, priceRevisionId?: string) {
    if (!data || !writable) return
    const choices = chosen.filter(row => row.offerId !== offerId)
    if (priceRevisionId) choices.push({ offerId, priceRevisionId })
    setDraft({ revision: draft?.revision ?? data.selectionRevision, choices })
    setSaved(false)
  }

  async function save() {
    if (!draft || !writable || staleRevision || invalid || blocked || !changed || lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    setSaved(false)
    try {
      await planPackages(cruiseId, undefined, { expectedSelectionRevision: draft.revision, selections: draft.choices })
      setDraft(null)
      setSaved(true)
      onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa lưu được lựa chọn gói.')
      if (mutationOutcomeUnknown(cause) || cause instanceof ApiError && [403, 409, 412].includes(cause.status)) {
        setBlocked(true)
        query.retry()
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return <Panel title="Gói bán chính thức">
    <div className={v3.section}>
      <p className={v3.muted}>Chọn gói và phiên bản giá mỗi khách đủ điều kiện để trình cùng hồ sơ chuyến.</p>
      <CrmReadFeedback query={query} label="gói bán chính thức" />
      {saved && <p role="status">Đã lưu lựa chọn gói bán chính thức.</p>}
      {error && <Notice title="Chưa xác nhận đã lưu lựa chọn" tone="error">{error}</Notice>}
      {(staleRevision || blocked || invalid && data) && <Notice title="Cần đối chiếu lại gói và phiên bản giá" tone="warning">
        <p>{invalid ? 'Có gói hoặc giá đã chọn không còn đủ điều kiện. Đọc lại danh mục và cập nhật lựa chọn trước khi lưu.'
          : 'Đọc lại danh sách đã lưu trước khi gửi tiếp. Lựa chọn đang nhập vẫn được giữ.'}</p>
        {(staleRevision || blocked) && data && <p>Gói đang lưu: {data.selections.length ? data.selections.map(choice => {
          const offer = data.offers.find(row => row.product.offer.id === choice.offerId)?.product
          const price = offer?.prices.find(row => row.id === choice.priceRevisionId)
          return offer ? `${offer.template.version.name}${price ? `, giá phiên bản ${price.revisionNumber}` : ''}` : 'Gói không còn trong danh mục'
        }).join(' · ') : 'Chưa chọn gói'}</p>}
        <div className={v3.head}>
          <Button tone="secondary" size="compact" onClick={query.retry}>Tải lại danh mục gói</Button>
          {(staleRevision || blocked) && writable && data && draft && <Button tone="secondary" size="compact" onClick={() => {
            setDraft(changed ? { ...draft, revision: data.selectionRevision } : null)
            setBlocked(false)
            setError('')
          }}>Đã đối chiếu lựa chọn hiện hành</Button>}
        </div>
      </Notice>}
      {data && (data.offers.length ? <>
        <Field htmlFor="crm-official-package-search" label="Tìm gói bán chính thức">
          <input id="crm-official-package-search" type="search" name="packageSearch" value={search} onChange={event => { setSearch(event.target.value); setPage(0) }} />
        </Field>
        {visible.length ? <DataTable label="Gói bán chính thức" headers={['Gói du thuyền', 'Hạng cabin', 'Phiên bản giá', 'Giá mỗi khách', 'Lựa chọn']} numericColumns={[3]}>
          {visible.map(({ product, eligiblePriceRevisionId, planEligibility }) => {
            const { offer, template, prices } = product
            const choice = chosen.find(row => row.offerId === offer.id)
            const price = prices.find(row => row.id === eligiblePriceRevisionId)
            const stale = Boolean(choice && (eligiblePriceRevisionId !== choice.priceRevisionId || !planEligibility.eligible))
            return <tr key={offer.id}>
              <th scope="row">{template.version.name}<p className={v3.muted}>Mẫu phiên bản {template.version.versionNumber}</p>
                {template.benefits.length > 0 && <details>
                  <summary>{template.benefits.length} quyền lợi</summary>
                  <ul>{template.benefits.map(benefit => <li key={benefit.id}>
                    {template.resourceNames[benefit.serviceId ?? benefit.onboardActivityId ?? benefit.shoreExcursionId ?? ''] ?? 'Quyền lợi của gói'} · {inclusionLabels[benefit.inclusion]}
                  </li>)}</ul>
                </details>}
              </th>
              <td>{formatCabinCategory(offer.logicalCategory, offer.proposedCabinType)}</td>
              <td>{price ? `Phiên bản ${price.revisionNumber}` : 'Chưa có giá đủ điều kiện'}
                {stale && <p>Giá hoặc gói đã chọn cần được cập nhật.</p>}
                {planEligibility.blockers.length > 0 && <ul>{planEligibility.blockers.map((blocker, index) => <li key={index}>{blocker.message}</li>)}</ul>}
              </td>
              <td>{price ? formatMoney(price.amount, price.currencyCode) : 'Chưa có dữ liệu'}</td>
              <td>
                {choice && <p>{stale ? 'Lựa chọn đã lỗi thời' : 'Đã chọn'}{draft ? ' · Bản nháp' : ''}</p>}
                {writable && <div className={v3.head}>
                  {choice && <Button tone="text" size="compact" onClick={() => update(offer.id)}>Bỏ chọn</Button>}
                  {planEligibility.eligible && price && (!choice || stale) && <Button tone="secondary" size="compact"
                    onClick={() => update(offer.id, price.id)}>{stale ? 'Chọn phiên bản hiện hành' : 'Chọn vào hồ sơ'}</Button>}
                </div>}
              </td>
            </tr>
          })}
        </DataTable> : <Empty title="Không tìm thấy gói theo tên đã nhập" />}
        {pageCount > 1 && <nav className={v3.head} aria-label="Phân trang gói chính thức">
          <span>Trang {currentPage + 1}/{pageCount}</span>
          <Button tone="secondary" size="compact" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Trước</Button>
          <Button tone="secondary" size="compact" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>Sau</Button>
        </nav>}
      </> : <Empty title="Chưa có gói bán chính thức được chuẩn bị" />)}
      {missingOffers.map(choice => <Notice key={choice.offerId} title="Gói đã chọn không còn trong danh mục" tone="warning">
        {writable && <Button tone="secondary" size="compact" onClick={() => update(choice.offerId)}>Bỏ gói khỏi lựa chọn</Button>}
      </Notice>)}
      {editable && <div><Button busy={busy} disabled={!writable || !changed || invalid || staleRevision || blocked} onClick={() => void save()}>Lưu gói chính thức</Button></div>}
    </div>
  </Panel>
}



const inclusionLabels: Record<string, string> = { INCLUDED: 'Đã bao gồm', LIMITED_INCLUDED: 'Đã bao gồm · Có giới hạn', OPTIONAL: 'Mua thêm nếu lựa chọn', NOT_INCLUDED: 'Không bao gồm' }
const show = (value: unknown) => evidenceText(value) ?? 'Chưa có thông tin trong bản đã gửi'
export function FrozenPlanPackages({ snapshot, showSaleCaps = false }: { snapshot: unknown; showSaleCaps?: boolean }) {
  const frozen = planEvidence(snapshot)
  if (!frozen.hasPackages && frozen.saleScope !== 'CABIN_ONLY') return <Notice title="Chưa có bằng chứng gói trong hồ sơ">Cần đọc lại bản đã gửi trước khi xét duyệt.</Notice>
  return <section className={styles.commercial} aria-label="Gói và giá trong hồ sơ đã gửi">
    <div className={frozen.saleScope === 'CABIN_ONLY' ? v3.section : styles.commercialGrid}>
      {frozen.saleScope === 'CABIN_ONLY' ? <div>
        <h3>{saleScopeLabels.CABIN_ONLY}</h3>
        {!frozen.valid && <Notice title="Bằng chứng bán phòng trong bản đã gửi chưa đầy đủ" tone="error">Đối chiếu giá phòng, thuế và phí cảng trong hồ sơ.</Notice>}
      </div> : <div className={styles.commercialBox}>
        <h3>Gói du thuyền trong hồ sơ ({frozen.packages.length})</h3>
        {!frozen.packages.length && <p>Hồ sơ chưa chọn gói du thuyền.</p>}
        {frozen.packages.map((item, index) => <section className={styles.package} key={item.offerId ?? index}>
          <div className={styles.packageTitleRow}>
            <h4>{item.name ?? 'Chưa có tên gói trong hồ sơ'}</h4>
            <Badge label={`Phiên bản gói ${item.version ?? '—'} · Bảng giá lần ${item.priceRevision ?? '—'}`} tone="neutral" />
          </div>
          <p className={styles.reference}>{item.category ?? 'Chưa có hạng cabin'}</p>
          <p className={styles.packagePrice}>{item.amount !== null && (item.currency === 'USD' || item.currency === 'VND') && item.priceUnit === 'PERSON' ? `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 }).format(item.amount)} ${item.currency}/người` : 'Chưa xác nhận được giá'}</p>
          {showSaleCaps && (item.maxSaleQuantity !== null || item.maxCabins !== null) && <p>Giới hạn đã trình · {item.maxSaleQuantity != null ? `${item.maxSaleQuantity.toLocaleString('vi-VN')} khách` : 'Chưa có giới hạn khách'} · {item.maxCabins != null ? `${item.maxCabins.toLocaleString('vi-VN')} cabin` : 'Chưa có giới hạn cabin'}</p>}
          {!item.valid && <Notice title="Bằng chứng giá chưa đầy đủ" tone="error">Đọc lại hồ sơ để đối chiếu đúng gói và phiên bản giá trước khi quyết định.</Notice>}
          {item.benefits.length === 0 ? (
            <p className={styles.reference}>Không có quyền lợi bổ sung đi kèm trong gói này.</p>
          ) : (
            <details className={styles.group}><summary>Quyền lợi đi kèm <span>{item.benefits.length} quyền lợi</span></summary><div className={styles.groupBody}>
              {item.benefits.map((benefit, bIndex) => {
                const binding = item.bindings.find(b => b.benefit_id === benefit.benefit_id)
                const resource = frozenResource(snapshot, binding ?? benefit)
                const quantity = evidenceNumber(benefit.quantity_limit)
                return <section key={evidenceText(benefit.benefit_id) ?? bIndex}>
                  <strong>{resource.name ?? resource.kind}</strong>
                  {!resource.name && <p>Chưa có tên trong bản đã gửi. </p>}
                  <p>{inclusionLabels[String(benefit.inclusion)] ?? 'Chưa xác định loại quyền lợi'}</p>
                  {benefit.inclusion === 'LIMITED_INCLUDED' && <p>Giới hạn: {quantity ?? 'Chưa có số lượng'} · {benefit.usage_unit==='PARTICIPATION'?'Lần tham gia':show(benefit.service_unit_code ?? benefit.usage_unit)}</p>}
                  {benefit.usage_policy === 'UNLIMITED' && <p>Sử dụng không giới hạn theo chính sách của bản đã gửi.</p>}
                  {typeof benefit.requires_reservation === 'boolean' && <p>{benefit.requires_reservation ? 'Cần đăng ký trước; quyền lợi chưa giữ suất phục vụ.' : 'Không yêu cầu đăng ký theo cấu hình quyền lợi.'}</p>}
                  {evidenceText(benefit.eligibility) && <p>{String(benefit.eligibility)}</p>}
                  {benefit.usage_starts_at != null && <p>Được sử dụng từ: {journeyTime(String(benefit.usage_starts_at))}</p>}
                  {benefit.usage_ends_at != null && <p>Được sử dụng đến: {journeyTime(String(benefit.usage_ends_at))}</p>}
                  <p>{binding ? 'Đã gắn lần phục vụ trong hồ sơ' : 'Chưa có liên kết lần phục vụ trong hồ sơ'}</p>
                  {resource.row.start_time != null && <p>Bắt đầu (giờ Việt Nam): {journeyTime(String(resource.row.start_time))}</p>}
                  {resource.row.end_time != null && <p>Kết thúc (giờ Việt Nam): {journeyTime(String(resource.row.end_time))}</p>}
                  {resource.row.service_id != null && <ul>{(Array.isArray(frozen.source.servingWindows) ? frozen.source.servingWindows : []).map(evidenceRow).filter(w => w.service_id === resource.id).map((w, i) => <li key={i}>{journeyTime(String(w.starts_at))} – {journeyTime(String(w.ends_at))}{w.location ? ` · ${String(w.location)}` : ''}</li>)}</ul>}
                </section>
              })}
            </div></details>
          )}
        </section>)}
      </div>}

      <section className={styles.commercialBox}>
        <h3>Thuế và phí cảng trong hồ sơ</h3>
        <div className={styles.termsGrid}>
          {(['tax', 'portFee'] as const).map(key => {
            const charge = evidenceRow(frozen.terms[key])
            return <div key={key} className={styles.termItem}>
              <strong>{key === 'tax' ? 'Thuế áp dụng' : 'Phí cảng'}: {chargeText(charge, key === 'tax', evidenceRow(frozen.source.cruise).sale_currency)}</strong>
              {evidenceText(charge.reason) && <p>Lý do: {String(charge.reason)}</p>}
              {evidenceText(charge.evidence) && <p className={styles.reference}>Căn cứ: {String(charge.evidence)}</p>}
            </div>
          })}
        </div>
      </section>
    </div>
  </section>
}

function PlanTermsReference({ terms }: { terms: CrmRead<CurrentSaleTerms> }) {
  return <section className={styles.selectionTerms} aria-label="Thuế và phí cảng của hồ sơ"><h3>Thuế và phí cảng</h3>
    <CrmReadFeedback query={terms} label="thuế và phí cảng" />
    {terms.data && <CurrentPlanTerms data={terms.data} />}
  </section>
}
