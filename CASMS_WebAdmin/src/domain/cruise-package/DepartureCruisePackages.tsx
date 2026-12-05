import { routes } from '@/shared/routing'
import {CruisePackageAddons} from './Addons'
import {CruisePackageMappingEvidence} from './cabin-mapping'
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Modal, Notice, Panel, Tabs, UnsavedForms, useFormChanges, useWorkspaceChange } from '@/shared/ui'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import { cruisePackageApi, type Benefit, type CruisePackageContext, type CruisePackageOffer, type OfferInput } from './api'
import { PackageProgramWorkspace } from './PackageProgramWorkspace'
import {QueryState} from './Workspace'
import {useShipPackageTemplates} from './ship-template-options'
import {inclusionLabels,lifecycle} from './labels'
import {useCruisePackageMutation} from './useCruisePackageMutation'
import {appliedTemplateOffer, confirmedOfferMutation, type OfferMutationIntent} from './offer-lifecycle'
import styles from './Workspace.module.css'
import {benefitQuantity} from './benefit-copy'
import { journeyTime, wallTimeToInstant, zonedInput, SHIP_TIME_ZONE } from '@/shared/lib/journey-time'

type Run=(action:()=>Promise<unknown>,message:string,intent?:OfferMutationIntent)=>Promise<boolean>
type MissingTourDetail = { id: string; name: string }

function extractMissingToursError(cause: ApiError | Error | null | undefined): { packageName: string; missingTours: MissingTourDetail[]; message: string } | null {
  if (!(cause instanceof ApiError) || cause.code !== 'FARE_PACKAGE_SHORE_TOURS_MISSING') return null
  const details = cause.details && typeof cause.details === 'object' ? (cause.details as Record<string, unknown>) : {}
  const packageName = typeof details.packageName === 'string' && details.packageName ? details.packageName : ''
  const rawTours = Array.isArray(details.missingTours) ? details.missingTours : []
  const missingTours: MissingTourDetail[] = []
  for (const item of rawTours) {
    if (item && typeof item === 'object') {
      const r = item as { id?: unknown; name?: unknown }
      if (typeof r.id === 'string' && typeof r.name === 'string') {
        missingTours.push({ id: r.id, name: r.name })
      }
    }
  }
  return { packageName, missingTours, message: cause.message }
}

const offerConditionCopy: Record<string,string> = {
  OFFER_NOT_PUBLISHED:'Gói chưa được phát hành.',
  TEMPLATE_NOT_PUBLISHED:'Cần dùng phiên bản mẫu đã phát hành.',
  SHIP_CHANGED:'Tàu của chuyến đã thay đổi; cần kiểm tra lại phiên bản gói phù hợp.',
  PRICE_NOT_APPROVED:'Giá cần được Quản lý vận hành duyệt.',
  OUTSIDE_SALES_WINDOW:'Chưa ở trong thời gian bán của gói.',
  CABIN_INVENTORY_EXHAUSTED:'Hạng cabin này đã hết phòng trống khả dụng trên chuyến.',
  CABIN_MAPPING_INVENTORY_UNAVAILABLE:'Hạng cabin này đã hết phòng trống khả dụng trên chuyến.',
  CABIN_MAPPING_CONFIRMATION_REQUIRED:'Tự động đối chiếu cabin theo tàu và hạng phòng (máy chủ đang chạy chưa đồng bộ chế độ tự động nên vẫn trả điều kiện xác nhận mapping cũ).',
  CABIN_MAPPING_STALE:'Danh sách cabin khả dụng theo tàu và hạng phòng vừa thay đổi; tải lại để đối chiếu.',
  FARE_CABIN_TYPE_NOT_ON_SHIP:'Tàu hiện tại chưa có cabin thuộc hạng phòng của phiên bản gói.',
  CABIN_TYPE_UNAVAILABLE_ON_SHIP:'Các cabin thuộc hạng phòng này trên tàu hiện chưa ở trạng thái sẵn sàng.',
  SERVICE_NOT_AVAILABLE_ON_SHIP:'Cần bố trí dịch vụ đang hoạt động trên tàu.',
  BENEFIT_OCCURRENCE_UNBOUND:'Cần liên kết quyền lợi với lần phục vụ/chương trình chuyến.',
  BENEFIT_OCCURRENCE_WRONG_CRUISE:'Cần chọn lần phục vụ thuộc đúng chuyến khởi hành này.',
  INCLUDED_BENEFIT_UNAVAILABLE:'Quyền lợi đi kèm chưa có lần phục vụ phù hợp trên chuyến.',
}

function toInputDateTime(iso?: string | null): string {
  if (!iso) return ''
  try {
    return zonedInput(iso, SHIP_TIME_ZONE).slice(0, 16)
  } catch {
    const d = new Date(iso)
    if (isNaN(d.getTime())) return ''
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
  }
}

function useOfferTemplateVersions(shipId: string | null | undefined, templateId: string | undefined, versionId: string) {
  return useReadQuery(
    `fare-offer-versions:${shipId ?? ''}:${templateId ?? ''}:${versionId}`,
    useCallback(signal => templateId ? cruisePackageApi.versions(templateId, signal) : Promise.resolve([]), [templateId]),
  )
}

function OfferForm({
  cruiseId,
  disabled,
  run,
  existing,
  initialVersionId = '',
  onClose,
  busy,
  feedback,
  lastError,
  onClearError,
  context,
  shipName,
  templates,
  appliedOffers = [],
  onOpenOffer,
}: {
  cruiseId: string
  disabled: boolean
  run: Run
  existing?: CruisePackageOffer
  initialVersionId?: string
  onClose?: () => void
  busy?: boolean
  feedback?: ReactNode
  lastError?: ApiError | Error | null
  onClearError?: () => void
  context?: CruisePackageContext | null
  shipName?: string | null
  templates: ReturnType<typeof useShipPackageTemplates>
  appliedOffers?: readonly CruisePackageOffer[]
  onOpenOffer?: (offerId: string) => void
}) {
  const [versionId, setVersionId] = useState(initialVersionId)
  const [logical, setLogical] = useState('')
  const [editedStart, setStart] = useState<string | null>(null)
  const [editedEnd, setEnd] = useState<string | null>(null)
  const [validation, setValidation] = useState('')

  const choices = templates.data?.filter(template => !existing ||
    template.templateId === existing.template.version.templateId && template.templateVersionId !== existing.offer.templateVersionId) ?? []
  const applied = !existing ? choices.filter(choice => appliedTemplateOffer(appliedOffers, choice.templateId)) : []
  const allApplied = choices.length > 0 && applied.length === choices.length
  const source = choices.find(choice => choice.templateVersionId === versionId)
  const existingOffer = !existing && source ? appliedTemplateOffer(appliedOffers, source.templateId) : undefined
  const versions = useOfferTemplateVersions(context?.shipId, source?.templateId, versionId)
  const selected = versions.data?.find(version => version.version.id === source?.templateVersionId &&
    version.version.status === 'PUBLISHED' && version.version.sourceShipId === context?.shipId)
  const references = selected?.logicalCategoryReferences.filter(reference =>
    reference.cabinType && source?.cabinTypes.includes(reference.cabinType)) ?? []
  const category = references.find(reference => reference.id === logical)
  const prefix = existing?.offer.id ?? 'new'

  const minSalesStart = toInputDateTime(context?.bookingOpensAt)
  const maxSalesEnd = toInputDateTime(context?.bookingClosesAt ?? context?.departureDatetime)
  const todayStart = toInputDateTime(new Date().toISOString())
  const start = editedStart ?? (existing ? toInputDateTime(existing.offer.salesStart) : (minSalesStart || todayStart))
  const end = editedEnd ?? (existing ? toInputDateTime(existing.offer.salesEnd) : maxSalesEnd)
  useFormChanges(Boolean(versionId || logical) || editedStart !== null || editedEnd !== null)

  const applyCruiseBookingWindow = () => {
    if (minSalesStart) setStart(minSalesStart)
    if (maxSalesEnd) setEnd(maxSalesEnd)
    setValidation('')
  }


  const unavailable = disabled || templates.loading || versions.loading || Boolean(templates.error || versions.error)
  const formId = 'departure-offer-' + prefix
  const submit = !existing && allApplied && !versionId ? null : (
    <Button
      type="submit"
      form={formId}
      disabled={unavailable || Boolean(existingOffer) || !selected || !category?.cabinType || !start || !end}
    >
      {existing ? 'Lưu cấu hình nâng phiên bản' : 'Lưu gói nháp'}
    </Button>
  )

  const form = (
    <form
      id={formId}
      className={styles.form}
      noValidate
      onSubmit={async e => {
        e.preventDefault()
        if (unavailable || existingOffer || !selected || !category?.cabinType) return
        setValidation('')
        let salesStart: string, salesEnd: string
        try {
          salesStart = wallTimeToInstant(start, SHIP_TIME_ZONE)
          salesEnd = wallTimeToInstant(end, SHIP_TIME_ZONE)
        } catch {
          setValidation('Nhập thời gian bán hợp lệ theo giờ Việt Nam.')
          return
        }
        const parsedStart = Date.parse(salesStart)
        const parsedEnd = Date.parse(salesEnd)
        if (!start || !end || isNaN(parsedStart) || isNaN(parsedEnd) || parsedStart >= parsedEnd) {
          setValidation('Chọn hạng phòng và thời gian bán hợp lệ; thời điểm bắt đầu phải trước kết thúc.')
          return
        }
        if (context?.bookingOpensAt && parsedStart < Date.parse(context.bookingOpensAt)) {
          setValidation('Thời gian bắt đầu bán không được trước thời gian mở nhận đặt chỗ của chuyến (' + journeyTime(context.bookingOpensAt) + ').')
          return
        }
        if (context?.bookingClosesAt && parsedEnd > Date.parse(context.bookingClosesAt)) {
          setValidation('Thời gian kết thúc bán không được sau thời gian đóng nhận đặt chỗ của chuyến (' + journeyTime(context.bookingClosesAt) + ').')
          return
        }
        const input: OfferInput = {
          templateVersionId: selected.version.id,
          logicalCategory: category.name,
          logicalCategoryId: category.id,
          proposedCabinType: category.cabinType,
          salesStart,
          salesEnd
        }
        const ok = await run(
          () => existing ? cruisePackageApi.upgradeOffer(cruiseId, existing.offer.id, existing.offer.revision, input) : cruisePackageApi.createOffer(cruiseId, input),
          existing ? 'Đã áp dụng phiên bản mẫu mới. Kiểm tra thành phần chương trình và tạo phiên bản giá mới.' : 'Đã lưu gói du thuyền nháp của chuyến. Chưa phát hành hoặc mở bán.',
          existing ? {kind:'upgrade',offerId:existing.offer.id,templateVersionId:selected.version.id} : {kind:'create',templateId:selected.version.templateId},
        )
        if (ok) {
          onClose?.()
          setVersionId('')
          setLogical('')
          setStart(null)
          setEnd(null)
        }
      }}
    >
      {existing && <Notice tone="warning" title="Gói sẽ trở về bản nháp">
        Kiểm tra lại quyền lợi và tạo giá cho phiên bản mới.
      </Notice>}
      <QueryState loading={templates.loading || versions.loading} error={templates.error ?? versions.error} />
      {(templates.error || versions.error) && (
        <Button tone="secondary" onClick={() => { templates.retry(); versions.retry() }}>
          Tải lại lựa chọn
        </Button>
      )}

      {!existing && templates.data?.length === 0 && (
        <Notice title="Tàu chưa có mẫu gói đã phát hành" tone="warning">
          <p>Chọn tàu này khi tạo mẫu rồi phát hành để dùng cho chuyến.</p>
          <ButtonLink tone="secondary" to={`/asm/catalog/cruise-package-templates?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`}>Mở danh sách mẫu gói</ButtonLink>
        </Notice>
      )}

      {validation && <Notice tone="error" title="Cần kiểm tra thông tin gói">{validation}</Notice>}
      {!existing && allApplied && <Notice title="Tất cả mẫu gói phù hợp đã có trong chuyến">
        <p>Mở gói hiện có để chỉnh sửa hoặc áp dụng phiên bản mẫu mới.</p>
      </Notice>}
      {!existing && applied.length > 0 && <section aria-label="Mẫu gói đã có trong chuyến">
        <h4>Gói đã áp dụng trên chuyến này</h4>
        <p className={styles.offerMeta}>Các gói dưới đây đã có trên chuyến. Mở đúng gói để chỉnh sửa hoặc nâng phiên bản, thay vì thêm lại.</p>
        <DataTable label="Gói đã áp dụng trên chuyến này" headers={['Gói trên chuyến', 'Phiên bản đang áp dụng', 'Hạng cabin', 'Thao tác']}>
          {applied.map(choice => {
            const item = appliedTemplateOffer(appliedOffers, choice.templateId)!
            const shortId=item.offer.id.slice(0,8)
            const cabin=cabinTypeLabel(item.offer.proposedCabinType)
            return <tr key={item.offer.id}>
              <th scope="row"><div>{item.template.version.name}</div><span className={styles.offerMeta}>Mã gói trên chuyến: {shortId}</span></th>
              <td>Phiên bản {item.template.version.versionNumber}</td>
              <td>{cabin}</td>
              <td><Button type="button" tone="secondary" size="compact" disabled={disabled}
                aria-label={`Mở gói ${item.template.version.name}, phiên bản ${item.template.version.versionNumber}, ${cabin}, mã ${shortId}`}
                onClick={()=>onOpenOffer?.(item.offer.id)}>Mở gói {shortId}</Button></td>
            </tr>
          })}
        </DataTable>
      </section>}

      {(() => {
        const missingTourErr = extractMissingToursError(lastError)
        if (!missingTourErr) return null
        return (
          <Notice
            tone="error"
            title={missingTourErr.packageName
              ? `Không thể áp dụng gói ${missingTourErr.packageName} do thiếu tour trên bờ`
              : 'Chuyến chưa có đủ tour trên bờ trong mẫu gói'}
          >
            <p>{missingTourErr.message}</p>
            {missingTourErr.missingTours.length > 0 && (
              <ul>
                {missingTourErr.missingTours.map(tour => (
                  <li key={tour.id}><strong>{tour.name}</strong></li>
                ))}
              </ul>
            )}
            <div className={styles.listActions}>
              <ButtonLink tone="secondary" size="compact" to={`/asm/catalog/cruise-package-templates?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`}>
                Mở danh sách mẫu gói
              </ButtonLink>
            </div>
          </Notice>
        )
      })()}

      {(!allApplied || existing || versionId) && <>
      <section className={styles.offerSourceFields} aria-labelledby={`fare-source-${prefix}`}>
        <h4 id={`fare-source-${prefix}`}>Mẫu gói và hạng cabin</h4>
        {shipName && <p>Tàu áp dụng <strong>{shipName}</strong></p>}
        <Field htmlFor={`fare-version-${prefix}`} label="Mẫu gói đã phát hành">
          <select
            id={`fare-version-${prefix}`}
            required
            value={source?.templateVersionId ?? ''}
            disabled={disabled || templates.loading || Boolean(templates.error) || !choices.length}
            onChange={event => {
              setVersionId(event.target.value)
              setLogical('')
              setValidation('')
              onClearError?.()
            }}
          >
            <option value="">Chọn mẫu gói</option>
            <optgroup label={existing?'Phiên bản mẫu khác của cùng gói':'Mẫu gói khác có thể thêm'}>
              {choices.filter(choice=>existing||!appliedTemplateOffer(appliedOffers,choice.templateId)).map(choice=>(
                <option key={choice.templateVersionId} value={choice.templateVersionId}>{choice.name} · {choice.cabinTypes.map(cabinTypeLabel).join(', ')} · Mã mẫu {choice.templateId.slice(0,8)}</option>
              ))}
            </optgroup>
            {!existing&&applied.length>0&&<optgroup label="Đã có gói trong chuyến — không thể thêm lại" disabled>
              {applied.map(choice=><option key={choice.templateVersionId} value={choice.templateVersionId} disabled>{choice.name} · {choice.cabinTypes.map(cabinTypeLabel).join(', ')} · Mã mẫu {choice.templateId.slice(0,8)} · Đã có trên chuyến</option>)}
            </optgroup>}
          </select>
        </Field>
        {selected&&<p className={styles.offerMeta}><strong>{selected.version.name}</strong> · Phiên bản {selected.version.versionNumber} · Hạng cabin hỗ trợ: {source?.cabinTypes.map(cabinTypeLabel).join(', ')}</p>}
        {selected && selected.benefits.length > 0 && (
          <div>
            <p className={styles.offerMeta}>Quyền lợi trong mẫu ({selected.benefits.length}):</p>
            <ul className={styles.templatePreviewList}>
              {selected.benefits.map(b => (
                <li key={b.id}>
                  <strong>{selected.resourceNames[b.id] ?? b.id}</strong> · {inclusionLabels[b.inclusion]}
                  {b.quantityLimit != null ? ` (${benefitQuantity(b.quantityLimit, b)})` : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
        {source && !versions.loading && !versions.error && !references.length && (
          <Notice title="Mẫu gói chưa dùng được trên tàu này" tone="warning">
            Kiểm tra hạng cabin trong mẫu hoặc chọn mẫu khác.
          </Notice>
        )}
        {selected && references.length > 0 && (
          <Field htmlFor={`fare-logical-${prefix}`} label="Hạng cabin trên tàu"
            hint="Hệ thống tự động đối chiếu cabin khả dụng trên tàu theo hạng cabin của phiên bản gói và dùng chung tồn kho thực tế.">
            <select
              id={`fare-logical-${prefix}`}
              required
              value={category?.id ?? ''}
              disabled={unavailable}
              onChange={event => {
                setLogical(event.target.value)
                setValidation('')
              }}
            >
              <option value="">Chọn hạng cabin</option>
              {references.map(reference => (
                <option key={reference.id} value={reference.id}>{cabinTypeLabel(reference.cabinType ?? '')}</option>
              ))}
            </select>
          </Field>
        )}
      </section>

      <div className={styles.stepGroup}>
        <div className={styles.stepHeader}>
          <h4 className={styles.stepTitle}>
            Thời gian mở bán gói du thuyền
          </h4>
          {context && (context.bookingOpensAt || context.bookingClosesAt) && (
            <Button
              type="button"
              tone="secondary"
              onClick={applyCruiseBookingWindow}
              disabled={unavailable}
            >
              Đặt theo khung nhận đặt chỗ của chuyến
            </Button>
          )}
        </div>

        {context && (context.bookingOpensAt || context.bookingClosesAt || context.departureDatetime) && (
          <div className={styles.windowCard}>
            <div className={styles.windowHeader}>
              <span className={styles.windowTitle}>
                Khung nhận đặt chỗ của chuyến khởi hành
              </span>
            </div>
            <div className={styles.windowFacts}>
              <div className={styles.windowFactItem}>
                <span className={styles.windowFactLabel}>Mở nhận đặt chỗ</span>
                <span className={styles.windowFactValue}>
                  {context.bookingOpensAt ? journeyTime(context.bookingOpensAt) : 'Chưa thiết lập'}
                </span>
              </div>
              <div className={styles.windowFactItem}>
                <span className={styles.windowFactLabel}>Đóng nhận đặt chỗ</span>
                <span className={styles.windowFactValue}>
                  {context.bookingClosesAt ? journeyTime(context.bookingClosesAt) : 'Chưa thiết lập'}
                </span>
              </div>
              <div className={styles.windowFactItem}>
                <span className={styles.windowFactLabel}>Giờ khởi hành chuyến</span>
                <span className={styles.windowFactValue}>
                  {context.departureDatetime ? journeyTime(context.departureDatetime) : 'Chưa thiết lập'}
                </span>
              </div>
            </div>
          </div>
        )}

        <div className={styles.fieldGrid2}>
          <DateTime24Field
            id={`fare-start-${prefix}`}
            label="Bắt đầu bán"
            required
            value={start}
            minDate={minSalesStart ? minSalesStart.slice(0, 10) : undefined}
            maxDate={maxSalesEnd ? maxSalesEnd.slice(0, 10) : undefined}
            disabled={unavailable}
            onChange={nextVal => {
              setStart(nextVal)
              setValidation('')
            }}
          />

          <DateTime24Field
            id={`fare-end-${prefix}`}
            label="Kết thúc bán"
            hint={context?.bookingClosesAt ? `Khung đóng lúc: ${journeyTime(context.bookingClosesAt)}` : 'Thời điểm đóng nhận đặt chỗ cho gói'}
            required
            value={end}
            minDate={minSalesStart ? minSalesStart.slice(0, 10) : undefined}
            maxDate={maxSalesEnd ? maxSalesEnd.slice(0, 10) : undefined}
            disabled={unavailable}
            onChange={nextVal => {
              setEnd(nextVal)
              setValidation('')
            }}
          />
        </div>

        <p className={styles.templateHint}>
          Hiển thị theo giờ Việt Nam (UTC+7).
        </p>
      </div>

      </>}
      {!onClose && submit}
    </form>
  )

  if (!onClose) return form
  return (
    <Modal
      variant="drawer"
      large
      title={existing ? 'Áp dụng phiên bản mẫu khác' : 'Thêm gói du thuyền'}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={onClose}>Hủy</Button>
          {submit}
        </>
      }
    >
      {feedback}
      {form}
    </Modal>
  )
}
function PackageBenefitInfo({item,benefit}:{item:CruisePackageOffer;benefit:Benefit}) {
  const details: string[] = [inclusionLabels[benefit.inclusion]]
  if (benefit.quantityLimit != null) details.push(benefitQuantity(benefit.quantityLimit, benefit))
  if (benefit.requiresReservation != null) {
    details.push(benefit.requiresReservation ? 'Cần đặt lịch trước' : 'Không cần đặt lịch')
  }
  if (benefit.usageStartsAt || benefit.usageEndsAt) {
    details.push(
      `Hiệu lực: ${benefit.usageStartsAt ? journeyTime(benefit.usageStartsAt) : '—'} – ${benefit.usageEndsAt ? journeyTime(benefit.usageEndsAt) : '—'}`,
    )
  }
  return <div className={styles.offerRow}>
    <div>
      <strong>{item.template.resourceNames[benefit.id]??'Chưa đọc được tên quyền lợi'}</strong>
      <p className={styles.offerMeta}>{details.join(' · ')}</p>
      {benefit.eligibility && <p className={styles.offerMeta}>Điều kiện áp dụng: {benefit.eligibility}</p>}
    </div>
  </div>
}
function OfferCard({item,context,disabled,run,shipName,feedback,lastError,onClearError,templates,focusBenefits=false,inDrawer=false,isAsmWorkspace=false,onOpenProgramCheck,onRemove}:{isAsmWorkspace?:boolean;shipName?:string|null;item:CruisePackageOffer;context:CruisePackageContext;disabled:boolean;run:Run;feedback:ReactNode;lastError?:ApiError|Error|null;onClearError?:()=>void;templates:ReturnType<typeof useShipPackageTemplates>;defaultOpen?:boolean;focusBenefits?:boolean;inDrawer?:boolean;onOpenProgramCheck?:()=>void;onRemove?:()=>void}) {
  const access=useSessionAccess(),[detailTab,setDetailTab]=useState<'overview'|'benefits'|'prices'>(focusBenefits?'benefits':'overview'),[amount,setAmount]=useState(''),[upgrade,setUpgrade]=useState(false),[editingWindow,setEditingWindow]=useState(false),[winStart,setWinStart]=useState(''),[winEnd,setWinEnd]=useState(''),[winError,setWinError]=useState(''),[addingPrice,setAddingPrice]=useState(false),[reasons,setReasons]=useState<Record<string,string>>({})
  const [caps, setCaps] = useState<{ passengers: string; cabins: string; revision: number } | null>(null)
  const [priceRevision, setPriceRevision] = useState<number | null>(null)
  useFormChanges(Boolean(amount||editingWindow||caps||item.prices.some(price=>price.status==='SUBMITTED'&&reasons[price.id]?.trim())))
  const configure=context.canConfigure,checker=context.canReviewPrice,cruiseId=context.cruiseId,unified=context.unifiedPackageReview
  const canEditWindow=(configure||access.canDo('CRUISE_UPDATE_DRAFT'))&&!item.offer.saleEnabled&&context.planStatus!=='SUBMITTED'&&context.planStatus!=='APPROVED'
  function openWindowEditor(){
    setWinStart(toInputDateTime(item.offer.salesStart))
    setWinEnd(toInputDateTime(item.offer.salesEnd))
    setWinError('')
    setEditingWindow(true)
  }
  async function saveSalesWindow(e:FormEvent){
    e.preventDefault()
    setWinError('')
    let s:string,endIso:string
    try{
      s=wallTimeToInstant(winStart,SHIP_TIME_ZONE)
      endIso=wallTimeToInstant(winEnd,SHIP_TIME_ZONE)
    }catch{
      setWinError('Nhập thời gian bán hợp lệ theo giờ Việt Nam.')
      return
    }
    if(Date.parse(s)>=Date.parse(endIso)){
      setWinError('Thời điểm bắt đầu bán phải trước thời điểm kết thúc.')
      return
    }
    const ok=await run(()=>cruisePackageApi.updateSalesWindow(cruiseId,item.offer.id,item.offer.revision,s,endIso),'Đã cập nhật thời gian bán của gói du thuyền.')
    if(ok) setEditingWindow(false)
  }
  const templateId=item.template.version.templateId
  const canUpgrade=configure&&Boolean(templates.data?.some(template =>
    template.templateId === templateId && template.templateVersionId !== item.offer.templateVersionId))
  const price=item.prices.filter(entry=>entry.templateVersionId===item.offer.templateVersionId
    &&entry.offerCommercialRevision===item.offer.commercialRevision)
    .reduce<typeof item.prices[number]|null>((latest,entry)=>!latest||entry.revisionNumber>latest.revisionNumber?entry:latest,null)
  const blockers=[...new Set(item.eligibility.blockers.map(blocker=>offerConditionCopy[blocker.code]??blocker.message))]
  const prepBlockers=[...new Set((item.preparationEligibility?.blockers??[]).map(blocker=>offerConditionCopy[blocker.code]??blocker.message))]
  const canStartPrice=context.canCreatePrice&&(isAsmWorkspace
    ? !item.offer.saleEnabled && item.offer.shipId===context.shipId
    : !price||price.status==='RETURNED'||price.status==='APPROVED')
  const priceTitle=price?'Tạo giá thay thế':isAsmWorkspace?'Tạo phiên bản giá':'Tạo giá nháp'
  const canEditCaps=isAsmWorkspace && configure && !item.offer.saleEnabled &&
    item.offer.shipId===context.shipId && ['DRAFT','WITHDRAWN','REVISION_REQUESTED'].includes(context.planStatus)
  const openCaps=()=>{onClearError?.();setCaps({
    passengers: String(item.offer.maxSaleQuantity ?? ''), cabins: String(item.offer.maxCabins ?? ''), revision: item.offer.revision,
  })}
  const capIsValid=(value: string)=>/^[1-9]\d{0,9}$/.test(value)&&Number(value)<=2147483647
  const capsValid=!!caps&&capIsValid(caps.passengers)&&capIsValid(caps.cabins)
  const capsChanged=!!caps&&(Number(caps.passengers)!==item.offer.maxSaleQuantity||Number(caps.cabins)!==item.offer.maxCabins)
  const capsStale=!!caps&&caps.revision!==item.offer.revision
  async function saveCaps(event:FormEvent){
    event.preventDefault()
    if(disabled||!canEditCaps||!caps||!capsValid||!capsChanged||capsStale)return
    const maxSaleQuantity=Number(caps.passengers),maxCabins=Number(caps.cabins)
    const ok=await run(()=>cruisePackageApi.updateSaleCaps(cruiseId,item.offer.id,caps.revision,maxSaleQuantity,maxCabins),
      'Đã cập nhật giới hạn bán của gói.',{kind:'sale-caps',offerId:item.offer.id,revision:caps.revision,maxSaleQuantity,maxCabins})
    if(ok)setCaps(null)
  }
  const priceStale=isAsmWorkspace && priceRevision!==item.offer.revision
  const closePrice=()=>{setAmount('');setAddingPrice(false)}
  const vndCurrency=context.currency==='VND'
  const validAmount=vndCurrency?/^[1-9]\d{0,14}$/.test(amount.trim()):(/^\d{1,15}(\.\d{1,4})?$/.test(amount.trim())&&Number(amount.trim())>0)
  const benefits=item.template.benefits
  const includedBenefits=benefits.filter(b=>b.inclusion!=='NOT_INCLUDED')
  return <article className={inDrawer ? undefined : styles.offerCard}>
    <header className={styles.offerHeader}>
      <div>
        {!inDrawer && <h3>{item.template.version.name}</h3>}
        <p className={styles.offerMeta}>
          {cabinTypeLabel(item.offer.proposedCabinType)} · Phiên bản mẫu {item.template.version.versionNumber}
          {item.offer.logicalCategory && item.offer.logicalCategory.trim().toLowerCase() !== cabinTypeLabel(item.offer.proposedCabinType).trim().toLowerCase()
            ? ` · ${item.offer.logicalCategory}`
            : ''}
        </p>
      </div>
      <div className={styles.offerPriceSummary}>
        <strong>{price?`${new Intl.NumberFormat('vi-VN',{maximumFractionDigits:4}).format(Number(price.amount))} ${price.currencyCode}/người`:'Chưa có giá'}</strong>
        {price&&<Badge label={isAsmWorkspace&&price.status==='READY'?'Sẵn sàng đưa vào hồ sơ':lifecycle[price.status]} tone={price.status==='APPROVED'?'success':price.status==='RETURNED'?'error':'warning'}/>}
      </div>
    </header>
    {onRemove && <div className={styles.listActions}>
      <Button tone="danger" size="compact" disabled={disabled} onClick={onRemove}>Gỡ gói khỏi chuyến</Button>
    </div>}
    {isAsmWorkspace&&!addingPrice&&feedback}
    <fieldset className={styles.controls} disabled={disabled} aria-label={`Gói du thuyền ${item.template.version.name}, ${item.offer.logicalCategory}`}>
      <div style={{ padding: '0 var(--space-5, 20px)' }}>
        <Tabs
          id={`offer-detail-${item.offer.id}`}
          label="Chi tiết gói du thuyền"
          value={detailTab}
          onChange={setDetailTab}
          items={[
            { key: 'overview', label: 'Tổng quan' },
            { key: 'benefits', label: `Quyền lợi (${includedBenefits.length})` },
            { key: 'prices', label: `Phiên bản giá (${item.prices.length})` },
          ]}
        />
      </div>

      {detailTab === 'overview' && (
        <div className={styles.offerBody}>
          <p className={styles.offerMeta}>{cabinTypeLabel(item.offer.proposedCabinType)} · {journeyTime(item.offer.salesStart)} – {journeyTime(item.offer.salesEnd)} (giờ Việt Nam)</p>
          <CruisePackageMappingEvidence shipName={context.shipId===item.offer.shipId?shipName:null} mapping={item.cabinMapping}/>
          {isAsmWorkspace&&<section aria-label="Giới hạn bán">
            <h4>Giới hạn bán</h4>
            <p>Số khách tối đa {item.offer.maxSaleQuantity?.toLocaleString('vi-VN') ?? 'chưa cấu hình'} · Số cabin tối đa {item.offer.maxCabins?.toLocaleString('vi-VN') ?? 'chưa cấu hình'}</p>
            {canEditCaps&&!caps&&<Button tone="secondary" autoWidth onClick={openCaps}>Chỉnh giới hạn bán</Button>}
            {caps&&<form className={styles.form} onSubmit={event=>void saveCaps(event)}>
              <Field htmlFor="asm-max-sale-quantity" label="Số khách tối đa" hint="Nhập số nguyên dương."
                error={caps.passengers&&!capIsValid(caps.passengers)?'Nhập số nguyên từ 1 đến 2.147.483.647.':undefined}>
                <input id="asm-max-sale-quantity" inputMode="numeric" value={caps.passengers} onChange={event=>setCaps({...caps,passengers:event.target.value})}/>
              </Field>
              <Field htmlFor="asm-max-cabins" label="Số cabin tối đa" hint="Máy chủ đối chiếu với số cabin và sức chứa phù hợp."
                error={caps.cabins&&!capIsValid(caps.cabins)?'Nhập số nguyên từ 1 đến 2.147.483.647.':undefined}>
                <input id="asm-max-cabins" inputMode="numeric" value={caps.cabins} onChange={event=>setCaps({...caps,cabins:event.target.value})}/>
              </Field>
              {capsStale&&<Notice title="Gói đã có phiên bản mới" tone="warning">
                <p>Đối chiếu số liệu hiện hành hiển thị bên trên trước khi xác nhận phiên bản mới.</p>
                <Button type="button" tone="secondary" onClick={()=>setCaps({...caps,revision:item.offer.revision})}>Dùng phiên bản gói hiện hành</Button>
              </Notice>}
              <div className={styles.actions}>
                <Button type="submit" autoWidth disabled={!canEditCaps||!capsValid||!capsChanged||capsStale}>Lưu giới hạn</Button>
                <Button type="button" autoWidth tone="secondary" onClick={()=>setCaps(null)}>Đóng</Button>
              </div>
            </form>}
          </section>}
          <div className={styles.listActions}>
            {canEditWindow&&!editingWindow&&<Button autoWidth tone="secondary" onClick={openWindowEditor}>Chỉnh sửa thời gian bán</Button>}
            {canUpgrade&&<Button autoWidth tone="secondary" onClick={()=>setUpgrade(true)}>Áp dụng phiên bản mẫu khác</Button>}
          </div>
          {editingWindow&&<form className={styles.form} noValidate onSubmit={e=>void saveSalesWindow(e)}>
            <div className={styles.listActions}>
              <Button type="button" autoWidth size="compact" tone="secondary" onClick={()=>setWinStart(toInputDateTime(new Date().toISOString()))}>Bắt đầu từ hôm nay</Button>
              {context.bookingOpensAt&&<Button type="button" autoWidth size="compact" tone="secondary" onClick={()=>{setWinStart(toInputDateTime(context.bookingOpensAt));if(context.bookingClosesAt)setWinEnd(toInputDateTime(context.bookingClosesAt))}}>Theo lịch đặt chỗ chuyến</Button>}
            </div>
            <DateTime24Field id={`win-start-${item.offer.id}`} label="Bắt đầu bán (giờ Việt Nam) *" minDate={context.bookingOpensAt?toInputDateTime(context.bookingOpensAt).slice(0,10):undefined} maxDate={context.bookingClosesAt?toInputDateTime(context.bookingClosesAt).slice(0,10):undefined} required value={winStart} onChange={setWinStart}/>
            <DateTime24Field id={`win-end-${item.offer.id}`} label="Kết thúc bán (giờ Việt Nam) *" minDate={(winStart||(context.bookingOpensAt?toInputDateTime(context.bookingOpensAt):'')).slice(0,10)||undefined} maxDate={context.bookingClosesAt?toInputDateTime(context.bookingClosesAt).slice(0,10):undefined} required value={winEnd} onChange={setWinEnd}/>
            {winError&&<Notice title="Kiểm tra thời gian bán" tone="warning">{winError}</Notice>}
            <div className={styles.actions}>
              <Button type="submit" autoWidth>Lưu thời gian bán</Button>
              <Button type="button" autoWidth tone="secondary" onClick={()=>setEditingWindow(false)}>Hủy</Button>
            </div>
          </form>}
          {item.preparationEligibility && (
            <div style={{ marginTop: 'var(--space-4, 16px)' }}>
              <Notice
                tone={item.preparationEligibility.eligible ? 'success' : 'warning'}
                title={item.preparationEligibility.eligible ? 'Đủ điều kiện chuẩn bị (ASM)' : `Còn thiếu ${prepBlockers.length} mục chuẩn bị`}
              >
                {item.preparationEligibility.eligible ? (
                  <p>Thành phần bắt buộc và cấu hình gói phía ASM đã sẵn sàng.</p>
                ) : (
                  <>
                    <ul>{prepBlockers.map(message => <li key={message}>{message}</li>)}</ul>
                    {onOpenProgramCheck && (
                      <Button tone="secondary" size="compact" autoWidth onClick={onOpenProgramCheck}>
                        Kiểm tra &amp; bổ sung chương trình
                      </Button>
                    )}
                  </>
                )}
              </Notice>
            </div>
          )}
          {blockers.length > 0 && (
            <div style={{ marginTop: 'var(--space-3, 12px)' }}>
              <Notice tone="info" title="Điều kiện xét duyệt & mở bán (CRM/OPS)">
                <ul>{blockers.map(message => <li key={message}>{message}</li>)}</ul>
              </Notice>
            </div>
          )}
          {configure&&!isAsmWorkspace&&!unified&&item.offer.status==='DRAFT'&&<div className={styles.offerActions}>
            <Button disabled={disabled||!(item.publicationEligible ?? item.eligibility.blockers.every(b=>b.code==='OFFER_NOT_PUBLISHED'))} onClick={()=>void run(()=>cruisePackageApi.publishOffer(cruiseId,item.offer.id,item.offer.revision),'Đã phát hành gói du thuyền của chuyến; chưa mở bán.')}>Phát hành gói du thuyền</Button>
          </div>}
        </div>
      )}

      {detailTab === 'benefits' && (
        <div className={styles.offerBody}>
          {benefits.length===0&&<p>Gói chưa có quyền lợi.</p>}
          {benefits.map(benefit=><PackageBenefitInfo key={benefit.id} item={item} benefit={benefit}/>)}
          {onOpenProgramCheck && (
            <div style={{ marginTop: 'var(--space-3, 12px)' }}>
              <Button tone="secondary" size="compact" autoWidth onClick={onOpenProgramCheck}>
                Đối chiếu &amp; bổ sung vào chương trình
              </Button>
            </div>
          )}
        </div>
      )}

      {detailTab === 'prices' && (
        <div className={styles.offerBody}>
          {canStartPrice&&<div className={styles.listActions}>
            <Button autoWidth tone="secondary" onClick={()=>{onClearError?.();setPriceRevision(item.offer.revision);setAddingPrice(true)}}>{priceTitle}</Button>
          </div>}
          {!item.prices.length&&!context.canCreatePrice&&<p>Chưa có phiên bản giá.</p>}
          {item.prices.map(price=>{
            const isLegacy = price.templateVersionId!==item.offer.templateVersionId||price.offerCommercialRevision!==item.offer.commercialRevision
            const isCurrentApproved = price.id===item.currentApprovedPriceRevisionId
            return <div key={price.id} className={styles.card}>
              <strong>Phiên bản giá {price.revisionNumber}: {new Intl.NumberFormat('vi-VN',{maximumFractionDigits:4}).format(Number(price.amount))} {price.currencyCode}/người</strong>
              <p>
                <Badge label={isAsmWorkspace&&price.status==='READY'?'Sẵn sàng đưa vào hồ sơ':lifecycle[price.status]} tone={price.status==='APPROVED'||isAsmWorkspace&&price.status==='READY'?'success':price.status==='RETURNED'?'error':'warning'}/>{' '}
                {isCurrentApproved&&<Badge label="Giá hiện hành" tone="success"/>}{' '}
                {isLegacy&&<Badge label="Thuộc cấu hình cũ" tone="neutral"/>}
              </p>
              {price.reviewReason&&<p>Lý do xét duyệt: {price.reviewReason}</p>}
            {!isAsmWorkspace&&context.canCreatePrice&&price.status==='DRAFT'&&!isLegacy&&<Button onClick={()=>void run(()=>cruisePackageApi.reviewPrice(cruiseId,item.offer.id,price.id,price.revision,'submit'),unified?'Đã gửi phiên bản giá để Quản lý lịch trình chọn vào hồ sơ chuyến (chưa mở bán).':'Đã gửi phiên bản giá để Quản lý vận hành xét duyệt (chưa mở bán).')}>{unified?`Gửi giá để CRM chọn vào hồ sơ (bản ${price.revisionNumber})`:`Gửi duyệt phiên bản giá ${price.revisionNumber}`}</Button>}
            {!isAsmWorkspace&&checker&&price.createdBy!==access.userId&&price.submittedBy!==access.userId&&price.status==='SUBMITTED'&&!isLegacy&&<div className={styles.form}>
              <Field htmlFor={`fare-review-${price.id}`} label="Lý do xét duyệt (bắt buộc khi trả lại)"><textarea id={`fare-review-${price.id}`} maxLength={4000} value={reasons[price.id]??''} onChange={e=>setReasons(v=>({...v,[price.id]:e.target.value}))}/></Field>
              <div className={styles.actions}><Button onClick={()=>void run(()=>cruisePackageApi.reviewPrice(cruiseId,item.offer.id,price.id,price.revision,'approve',reasons[price.id]),'Đã phê duyệt phiên bản giá Gói du thuyền. Chưa phê duyệt thanh toán, hủy, phí hoặc mở bán.')}>Phê duyệt phiên bản giá {price.revisionNumber}</Button><Button tone="secondary" disabled={!reasons[price.id]?.trim()} onClick={()=>void run(()=>cruisePackageApi.reviewPrice(cruiseId,item.offer.id,price.id,price.revision,'return',reasons[price.id]),'Đã trả phiên bản giá kèm lý do.')}>Trả lại phiên bản giá {price.revisionNumber}</Button></div>
            </div>}
          </div>})}
        </div>
      )}
    </fieldset>
    {addingPrice&&<Modal variant="drawer" title={priceTitle} description={item.template.version.name}
      busy={disabled} onClose={closePrice} footer={<>
        <Button tone="secondary" disabled={disabled} data-overlay-dismiss onClick={closePrice}>Hủy</Button>
        <Button type="submit" form={`new-fare-price-${item.offer.id}`} disabled={disabled||!canStartPrice||!validAmount||priceStale}>{isAsmWorkspace?'Lưu phiên bản giá':'Lưu giá nháp'}</Button>
      </>}>
      {feedback}
      {priceStale&&<Notice title="Gói đã có phiên bản mới" tone="warning">
        <p>Kiểm tra giá và cấu hình hiện hành của gói trước khi lưu tiếp.</p>
        <Button tone="secondary" disabled={disabled} onClick={()=>setPriceRevision(item.offer.revision)}>Dùng phiên bản gói hiện hành</Button>
      </Notice>}
      <form id={`new-fare-price-${item.offer.id}`} onSubmit={async event=>{
        event.preventDefault()
        if(disabled||!canStartPrice||!validAmount||priceStale)return
        const intent:OfferMutationIntent|undefined=isAsmWorkspace&&access.userId?{
          kind:'price',offerId:item.offer.id,templateVersionId:item.offer.templateVersionId,
          commercialRevision:item.offer.commercialRevision,previousVersion:Math.max(0,...item.prices.map(entry=>entry.revisionNumber)),
          amount:amount.trim(),currency:context.currency,actor:access.userId,
        }:undefined
        const ok=await run(()=>cruisePackageApi.createPrice(cruiseId,item.offer.id,item.offer.revision,amount.trim()),
          isAsmWorkspace?'Đã lưu phiên bản giá để đưa vào hồ sơ.':'Đã lưu giá nháp.',intent)
        if(ok)closePrice()
      }}>
        <div className={styles.priceInputWrap}>
          <Field htmlFor={`fare-price-${item.offer.id}`} label={`Giá mới (${context.currency}/người)`} hint={vndCurrency?'Nhập số đồng nguyên dương (VND).':'Nhập số tiền dương (tối đa 4 chữ số thập phân).'}>
            <input id={`fare-price-${item.offer.id}`} required inputMode={vndCurrency?'numeric':'decimal'} value={amount}
              onChange={event=>setAmount(event.target.value)}/>
          </Field>
        </div>
      </form>
    </Modal>}
    {configure&&upgrade&&<OfferForm key={context.shipId} cruiseId={cruiseId} context={context} shipName={shipName} existing={item} templates={templates}
      disabled={disabled} busy={disabled} run={run} feedback={extractMissingToursError(lastError)?null:feedback} lastError={lastError} onClearError={onClearError} onClose={()=>{onClearError?.();setUpgrade(false)}}/>}
  </article>
}
type DepartureCruisePackagesProps = {cruiseId:string;cruiseStatus?:string;onChanged:()=>void;shipName?:string|null;renderAssignment?:(onChanged:()=>void)=>ReactNode;embedded?:boolean;initialOfferId?:string;isAsmWorkspace?:boolean;asmActive?:boolean;asmCoverage?:boolean;asmTourId?:string}

type PackageIntentRefItem = { templateId: string; templateVersionId: string; name: string; cabinTypes: string[] }
type PackageIntentRefView = { cruiseId: string; revision: number; intents: PackageIntentRefItem[] }

function AsmPackageIntentsBanner({
  cruiseId,
  offers,
  canCreateOffer,
  disabled,
  refreshKey,
  onCreateFromIntent,
}: {
  cruiseId: string
  offers: CruisePackageOffer[]
  canCreateOffer: boolean
  disabled: boolean
  refreshKey: number
  onCreateFromIntent: (templateVersionId: string) => void
}) {
  const access = useSessionAccess()
  const intentQuery = useReadQuery(
    `asm-offers-package-intents:${access.userId}:${cruiseId}:${refreshKey}`,
    useCallback(
      signal => apiRequest<PackageIntentRefView>(`/cruise-plans/${encodeURIComponent(cruiseId)}/package-intents`, { signal }),
      [cruiseId],
    ),
  )

  if (intentQuery.loading && !intentQuery.data) {
    return <p className={styles.offerMeta}>Đang tải gói dự kiến…</p>
  }

  if (intentQuery.error) {
    return (
      <Notice tone="warning" title="Chưa tải được gói dự kiến">
        <p>{intentQuery.error.message}</p>
        <Button tone="secondary" size="compact" autoWidth onClick={intentQuery.retry}>
          Thử lại
        </Button>
      </Notice>
    )
  }

  const intents = intentQuery.data?.intents ?? []
  if (intents.length === 0) {
    return <p className={styles.offerMeta}>Chuyến chưa gắn gói dự kiến từ Quản lý lịch trình.</p>
  }

  return (
    <details open={canCreateOffer}>
      <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 'var(--text-sm, 13px)', color: 'var(--fg, #0b2a4a)', marginBottom: '8px' }}>
        Gói dự kiến từ Quản lý lịch trình ({intents.length})
      </summary>
      <DataTable
        label="Danh sách gói dự kiến tham chiếu"
        headers={['Mẫu gói dự kiến', 'Hạng cabin', 'Đối chiếu gói thực tế', 'Thao tác']}
      >
        {intents.map(intent => {
          const matchedOffers = offers.filter(
            item => item.offer.templateVersionId === intent.templateVersionId || item.template.version.templateId === intent.templateId,
          )
          return (
            <tr key={intent.templateVersionId}>
              <th scope="row">{intent.name}</th>
              <td>{intent.cabinTypes.map(cabinTypeLabel).join(', ')}</td>
              <td>
                {matchedOffers.length > 0 ? (
                  <Badge label={`Đã tạo ${matchedOffers.length} gói`} tone="success" />
                ) : (
                  <Badge label="Chưa tạo gói" tone="warning" />
                )}
              </td>
              <td>
                {canCreateOffer ? (
                  <Button
                    tone={matchedOffers.length > 0 ? 'secondary' : 'primary'}
                    size="compact"
                    autoWidth
                    disabled={disabled}
                    onClick={() => onCreateFromIntent(intent.templateVersionId)}
                  >
                    Tạo gói từ mẫu
                  </Button>
                ) : (
                  <span className={styles.offerMeta}>Tham chiếu</span>
                )}
              </td>
            </tr>
          )
        })}
      </DataTable>
    </details>
  )
}

function DepartureOffersWorkspace({cruiseId,cruiseStatus,onChanged,shipName,renderAssignment,embedded=false,initialOfferId,isAsmWorkspace=false,asmActive=true,asmCoverage=false,asmTourId}:DepartureCruisePackagesProps) {
  const access=useSessionAccess(),[epoch,setEpoch]=useState(0)
  const requestChange=useWorkspaceChange()
  const [asmSection,setAsmSection]=useState<'offers'|'coverage'|'addons'>(asmCoverage?'coverage':'offers')
  const [routeCoverage,setRouteCoverage]=useState(asmCoverage)
  const [creatingOffer,setCreatingOffer]=useState(false)
  const [initialOfferVersionId,setInitialOfferVersionId]=useState('')
  const [programCheckOpen,setProgramCheckOpen]=useState(false)
  const [programUpdateMessage,setProgramUpdateMessage]=useState('')
  const [selectedOfferId,setSelectedOfferId]=useState<string|null>(initialOfferId ?? null)
  const [routeOfferId,setRouteOfferId]=useState(initialOfferId)
  if(routeCoverage!==asmCoverage){setRouteCoverage(asmCoverage);if(asmCoverage){setAsmSection('coverage');setSelectedOfferId(null)}}
  if(routeOfferId!==initialOfferId){
    setRouteOfferId(initialOfferId)
    if(initialOfferId){setSelectedOfferId(initialOfferId);setAsmSection('offers')}
  }
  const [removingOffer,setRemovingOffer]=useState<CruisePackageOffer|null>(null)
  const [syncing,setSyncing]=useState(false),[syncError,setSyncError]=useState('')
  const readGeneration=useRef(0),pendingIntent=useRef<OfferMutationIntent|null>(null)
  const [saved,setSaved]=useState<{offers:CruisePackageOffer[];context:CruisePackageContext}|null>(null)
  const readSnapshot=useCallback(async (signal?:AbortSignal)=>{
    const generation=++readGeneration.current
    const [offers,context]=await Promise.all([cruisePackageApi.offers(cruiseId,signal),cruisePackageApi.context(cruiseId,signal)])
    if(!signal?.aborted && generation===readGeneration.current){setSaved({offers,context});setSyncError('')}
    return {offers,context}
  },[cruiseId])
  const query=useReadQuery(`departure-fares:${access.userId}:${access.permissions.join(',')}:${cruiseId}:${epoch}:${asmActive}`,
    useCallback(signal=>asmActive?readSnapshot(signal):Promise.resolve(null),[asmActive,readSnapshot]))
  const refresh=useCallback(()=>setEpoch(v=>v+1),[])
  useEffect(()=>{
    if(!asmActive)return
    const onVisible=()=>{if(document.visibilityState==='visible')refresh()}
    window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',onVisible)
    return()=>{window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',onVisible)}
  },[asmActive,refresh])
  const mutation=useCruisePackageMutation(refresh,onChanged,async()=>{
    const latest=await readSnapshot()
    const confirmed=pendingIntent.current ? confirmedOfferMutation(latest.offers,pendingIntent.current) : false
    if(confirmed&&pendingIntent.current?.kind==='remove'){setRemovingOffer(null);setSelectedOfferId(null)}
    return confirmed
  })
  const run:Run=(action,message,intent)=>{
    pendingIntent.current=intent??null
    return mutation.run(async()=>{
      try{
        if(intent?.kind==='create'){
          // Recheck at submission, even when another browser changed the departure since this Drawer opened.
          const latest=await readSnapshot().catch(()=>{
            // No write was sent: this read failure is safe to retry after the list is refreshed.
            throw new ApiError('Chưa tải được gói mới nhất. Tải lại danh sách trước khi thêm gói; nội dung nhập được giữ nguyên.',409,'FARE_REFRESH_REQUIRED')
          })
          if(appliedTemplateOffer(latest.offers,intent.templateId))
            throw new ApiError('Gói này đã có trong chuyến. Bạn có thể chỉnh sửa gói hiện có thay vì thêm lại.',409,'FARE_TEMPLATE_ALREADY_APPLIED')
        }
        const result=await action().catch((cause:unknown)=>{
          if(cause instanceof ApiError&&cause.code==='FARE_CAP_EXCEEDS_CABIN_POOL')
            throw new ApiError('Số khách hoặc số cabin vượt số chỗ thực tế của các cabin phù hợp. Kiểm tra lại hạng phòng và giới hạn của gói.',cause.status,cause.code)
          throw cause
        })
        const latest=await readSnapshot()
        if(intent&&!confirmedOfferMutation(latest.offers,intent))
          throw new ApiError('Chưa xác nhận được dữ liệu gói vừa lưu. Đối chiếu kết quả trước khi thao tác tiếp.',502)
        return result
      }catch(cause){
        if(cause instanceof ApiError&&(cause.status===409||cause.code==='FARE_OFFER_RETIRED')){
          try{
            await readSnapshot();refresh();onChanged()
            if(cause.code==='FARE_OFFER_RETIRED'){setRemovingOffer(null);setSelectedOfferId(null)}
          }catch{setSyncError('Chưa tải được gói mới nhất. Nội dung nhập được giữ lại; tải lại trước khi tiếp tục.')}
        }
        throw cause
      }
    },message)
  }
  useFormChanges(false,mutation.busy)
  const disabled=mutation.busy||mutation.needsReview||syncing||query.loading||query.refreshing||Boolean(query.error||syncError)||!saved
  const data=saved
  const openExistingOffer=(id:string)=>requestChange(()=>{setCreatingOffer(false);setInitialOfferVersionId('');setSelectedOfferId(id);mutation.clearError()})
  const openCreate=async(versionId='')=>{
    if(disabled)return
    setSyncing(true)
    try{
      await readSnapshot()
      mutation.clearError();setInitialOfferVersionId(versionId);setCreatingOffer(true);setAsmSection('offers')
    }catch{setSyncError('Chưa tải được gói mới nhất. Tải lại trước khi thêm gói để tránh áp dụng trùng.')}
    finally{setSyncing(false)}
  }
  const canManageTemplates=access.roles.includes('ACTIVITY_SERVICE_MANAGER')&&access.canDo('TOUR_PACKAGE_MANAGE')
  const lockedReviewState=data?.context.planStatus==='APPROVED'||data?.context.planStatus==='SUBMITTED'
  const templates = useShipPackageTemplates(asmActive && canManageTemplates && data?.context.canConfigure ? data.context.shipId : null, epoch)
  const checkCoverage = asmActive && isAsmWorkspace && asmSection === 'coverage'
  const programCheckQuery = useReadQuery(
    `asm-inline-program-check:${access.userId}:${cruiseId}:${epoch}:${checkCoverage}`,
    useCallback(
      signal => (checkCoverage ? cruisePackageApi.programCheck(cruiseId, signal) : Promise.resolve(null)),
      [checkCoverage, cruiseId],
    ),
  )
  const includesReviewTour = (item: CruisePackageOffer) => !!asmTourId && item.template.benefits.some(benefit =>
    benefit.shoreExcursionId === asmTourId && (benefit.inclusion === 'INCLUDED' || benefit.inclusion === 'LIMITED_INCLUDED'))
  const offerRows = data?.offers.slice().sort((a,b)=>Number(includesReviewTour(b))-Number(includesReviewTour(a))) ?? []
  const activeOffer = data?.offers.find(item => item.offer.id === selectedOfferId) ?? null
  return <section className={styles.offerWorkspace} aria-label='Gói du thuyền của chuyến'>{!embedded&&!isAsmWorkspace&&<h2>Gói du thuyền của chuyến</h2>}
    <QueryState loading={query.loading} error={query.error}/>{!creatingOffer&&mutation.feedback}
    {syncError&&<Notice tone="error" title="Cần tải lại danh sách gói"><p>{syncError}</p><Button tone="secondary" onClick={refresh}>Tải lại danh sách gói</Button></Notice>}
    {programUpdateMessage&&<Notice tone="success" title="Đã cập nhật thành phần chương trình">{programUpdateMessage}</Notice>}
    {query.error&&<Button tone="secondary" onClick={query.retry}>Tải lại gói du thuyền</Button>}
    {isAsmWorkspace && asmActive && (
      <AsmPackageIntentsBanner
        cruiseId={cruiseId}
        offers={data?.offers ?? []}
        canCreateOffer={Boolean(canManageTemplates && data?.context.canConfigure)}
        disabled={disabled}
        refreshKey={epoch}
        onCreateFromIntent={templateVersionId => {void openCreate(templateVersionId)}}
      />
    )}
    {isAsmWorkspace && (
      <Tabs
        id={`asm-packages-${cruiseId}`}
        label="Nhóm công việc gói và quyền lợi"
        value={asmSection}
        onChange={setAsmSection}
        items={[
          { key: 'offers', label: data ? `Gói thực tế (${data.offers.length})` : 'Gói thực tế' },
          { key: 'coverage', label: 'Đối chiếu chương trình' },
          { key: 'addons', label: 'Dịch vụ mua thêm' },
        ]}
      />
    )}
    {(!isAsmWorkspace || asmSection === 'offers') && <>
    {(embedded&&data?.offers.length||canManageTemplates)&&<div className={styles.packagesToolbar}>
      {(embedded||isAsmWorkspace)&&data?.offers.length?<p className={styles.packagesCount}><strong>{data.offers.length}</strong> gói thực tế</p>:<span/>}
      {canManageTemplates&&<div className={styles.listActions}>
        {data && data.offers.length > 0 && (
          <Button
            tone="secondary"
            size="compact"
            autoWidth
            disabled={disabled}
            onClick={() => {
              setProgramUpdateMessage('')
              if (isAsmWorkspace) setAsmSection('coverage')
              else setProgramCheckOpen(true)
            }}
          >
            Đối chiếu chương trình
          </Button>
        )}
        {data?.context.canConfigure&&<Button size="compact" autoWidth busy={syncing} disabled={disabled} onClick={()=>{void openCreate()}}>Thêm gói du thuyền</Button>}
        {!isAsmWorkspace && <ButtonLink tone="secondary" size="compact" to={`/asm/catalog/cruise-package-templates?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`}>Mở mẫu gói du thuyền</ButtonLink>}
      </div>}
    </div>}
    {canManageTemplates && data?.context.canConfigure && !creatingOffer && templates.error && (
      <Notice title="Chưa tải được mẫu gói của tàu" tone="warning">
        <Button tone="secondary" size="compact" onClick={templates.retry}>Tải lại mẫu gói</Button>
      </Notice>
    )}
    {canManageTemplates&&data?.context.shipId&&!data.context.canConfigure&&(isAsmWorkspace ? (
      <p className={styles.offerMeta}>
        {data.context.planStatus==='APPROVED'
          ? 'Chỉ xem · Hồ sơ đã được phê duyệt.'
          : data.context.planStatus==='SUBMITTED'
            ? 'Chỉ xem · Hồ sơ đang chờ xét duyệt.'
            : 'Chỉ xem · Cấu hình gói hiện đang khóa theo trạng thái chuyến.'}
      </p>
    ) : (
      <Notice
        title={data.context.planStatus==='APPROVED'?'Hồ sơ đã phê duyệt · Chỉ xem':data.context.planStatus==='SUBMITTED'?'Hồ sơ đang chờ duyệt · Chỉ xem':'Chưa thể thêm gói cho chuyến'}
        tone={lockedReviewState?'info':'warning'}>
        {lockedReviewState?'Bạn có thể xem gói và phiên bản giá. Cấu hình gói đang được khóa theo trạng thái hồ sơ.':'Cấu hình gói chỉ khả dụng khi chuyến và hồ sơ đang cho phép chỉnh sửa.'}
      </Notice>
    ))}
    {data&&!data.context.shipId&&<Notice title="Chưa được phân công tàu" tone="warning"><p>Cần có tàu trước khi cấu hình gói du thuyền của chuyến.</p></Notice>}
    {access.canDo('TOUR_PACKAGE_ASSIGN')&&renderAssignment?.(()=>{refresh();onChanged()})}
    {!creatingOffer&&data?.offers.length===0&&!access.canDo('TOUR_PACKAGE_ASSIGN')&&<Empty title="Chưa có gói du thuyền thực tế"><p>{canManageTemplates ? 'Chọn mẫu gói đã phát hành (hoặc tạo từ Gói dự kiến bên trên) trước khi đối chiếu thành phần chương trình và lập giá.' : 'Đang chờ Quản lý hoạt động và dịch vụ cấu hình gói và gửi phiên bản giá.'}</p></Empty>}
    {data&&data.offers.length>0&&<div className={styles.packagesTableWrap}>
      <DataTable label="Tổng hợp gói du thuyền của chuyến" numericColumns={[4]} headers={['Tên gói','Phiên bản mẫu','Hạng cabin',cruiseStatus === 'COMPLETED' || cruiseStatus === 'CANCELLED' ? 'Quyền lợi đã ghi nhận' : 'Đáp ứng quyền lợi','Phiên bản giá','Trạng thái giá','Thao tác']}>
        {offerRows.map(item=>{
          const latestPrice=item.prices.filter(entry=>entry.templateVersionId===item.offer.templateVersionId
            &&entry.offerCommercialRevision===item.offer.commercialRevision)
            .reduce<typeof item.prices[number]|null>((latest,entry)=>!latest||entry.revisionNumber>latest.revisionNumber?entry:latest,null)
          const prepReady=item.preparationEligibility?.eligible
          const cabinLabel=cabinTypeLabel(item.offer.proposedCabinType)
          const isSelected = activeOffer?.offer.id === item.offer.id
          return <tr key={item.offer.id} className={isSelected ? styles.summarySelectedRow : undefined}>
            <th scope="row">
              <div>{item.template.version.name}</div>
              {item.offer.logicalCategory && item.offer.logicalCategory.trim().toLowerCase() !== cabinLabel.trim().toLowerCase() && (
                <span className={styles.offerMeta}>{item.offer.logicalCategory}</span>
              )}
            </th>
            <td>v{item.template.version.versionNumber}</td>
            <td>{cabinLabel}</td>
            <td>
              <Badge
                label={prepReady ? 'Đáp ứng quyền lợi' : 'Cần bổ sung chương trình'}
                tone={prepReady ? 'success' : 'warning'}
              />
            </td>
            <td data-numeric>
              {latestPrice
                ? `${new Intl.NumberFormat('vi-VN',{maximumFractionDigits:4}).format(Number(latestPrice.amount))} ${latestPrice.currencyCode} (bản ${latestPrice.revisionNumber})`
                : 'Chưa có giá'}
            </td>
            <td>
              {latestPrice ? (
                <Badge label={isAsmWorkspace&&latestPrice.status==='READY'?'Sẵn sàng đưa vào hồ sơ':lifecycle[latestPrice.status]} tone={latestPrice.status==='APPROVED'||isAsmWorkspace&&latestPrice.status==='READY'?'success':latestPrice.status==='RETURNED'?'error':'warning'}/>
              ) : (
                <Badge label="Chưa lập giá" tone="neutral"/>
              )}
            </td>
            <td>
              <Button
                type="button"
                size="compact"
                tone={isSelected ? 'primary' : 'secondary'}
                autoWidth
                aria-pressed={isSelected}
                onClick={() => setSelectedOfferId(item.offer.id)}
              >
                {isSelected ? 'Đang xem' : 'Xem chi tiết'}
              </Button>
            </td>
          </tr>
        })}
      </DataTable>
    </div>}
    </>}
    {isAsmWorkspace && asmSection === 'coverage' && (
      <Panel
        title="Đối chiếu thành phần chương trình theo gói"
        subtitle="Kiểm tra các dịch vụ và hoạt động bắt buộc từ gói thực tế đã gắn trên chuyến, sau đó bổ sung vào chương trình."
      >
        <QueryState loading={programCheckQuery.loading} error={programCheckQuery.error} />
        {programCheckQuery.error && (
          <Button tone="secondary" size="compact" autoWidth onClick={programCheckQuery.retry}>
            Thử lại kiểm tra
          </Button>
        )}
        {programCheckQuery.data && (
          <>
            {programCheckQuery.data.items.length === 0 ? (
              <Empty title="Chương trình đã đáp ứng đầy đủ thành phần của các gói thực tế" />
            ) : (
              <>
                <Notice tone="warning" title={`Còn ${programCheckQuery.data.items.length} thành phần chưa có trong chương trình`}>
                  <p>Bổ sung các thành phần còn thiếu tại tab Chương trình.</p>
                </Notice>
                <DataTable
                  label="Thành phần chương trình còn thiếu theo gói"
                  headers={['Thành phần', 'Loại', 'Yêu cầu đặt lịch', 'Áp dụng cho gói']}
                >
                  {programCheckQuery.data.items.map(item => (
                    <tr key={`${item.resourceType}:${item.resourceId}`}>
                      <th scope="row">{item.resourceName}</th>
                      <td>{item.resourceType === 'ACTIVITY' ? 'Hoạt động trên tàu' : 'Dịch vụ'}</td>
                      <td>{item.requiresSchedule ? 'Cần lịch phục vụ' : 'Không cần đặt lịch'}</td>
                      <td>{item.targets.map(t => t.offerName).join(', ')}</td>
                    </tr>
                  ))}
                </DataTable>
                {canManageTemplates && programCheckQuery.data.canUpdate && (
                  <div className={styles.listActions}>
                    <ButtonLink to={routes.asm.preparation.program(cruiseId, { programCheck: '1' })}>Bổ sung thành phần trong Chương trình</ButtonLink>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </Panel>
    )}
    {asmActive && data && activeOffer && <Modal
      variant="drawer"
      large
      title={activeOffer.template.version.name}
      busy={mutation.busy}
      onClose={() => setSelectedOfferId(null)}
    >
      <OfferCard
        key={activeOffer.offer.id}
        item={activeOffer}
        context={data.context}
        shipName={shipName}
        disabled={disabled}
        run={run}
        onRemove={canManageTemplates&&data.context.canConfigure?()=>{mutation.clearError();setRemovingOffer(activeOffer)}:undefined}
        feedback={mutation.feedback}
        lastError={mutation.lastError}
        onClearError={mutation.clearError}
        templates={templates}
        defaultOpen
        inDrawer
        isAsmWorkspace={isAsmWorkspace}
        focusBenefits={Boolean(initialOfferId && activeOffer.offer.id === initialOfferId) || includesReviewTour(activeOffer)}
        onOpenProgramCheck={canManageTemplates ? () => {
          setSelectedOfferId(null)
          setProgramUpdateMessage('')
          if (isAsmWorkspace) setAsmSection('coverage')
          else setProgramCheckOpen(true)
        } : undefined}
      />
    </Modal>}
    {creatingOffer&&<OfferForm key={`${data?.context.shipId}:${initialOfferVersionId}`} initialVersionId={initialOfferVersionId} templates={templates} appliedOffers={data?.offers} onOpenOffer={openExistingOffer} cruiseId={cruiseId} context={data?.context} shipName={shipName} disabled={disabled||!data?.context.canConfigure} run={run} busy={mutation.busy} feedback={extractMissingToursError(mutation.lastError)?null:mutation.feedback} lastError={mutation.lastError} onClearError={mutation.clearError} onClose={()=>{mutation.clearError();setCreatingOffer(false);setInitialOfferVersionId('')}}/>}
    {removingOffer&&<Modal title="Gỡ gói khỏi chuyến?" protectChanges={false} busy={mutation.busy} onClose={()=>setRemovingOffer(null)} footer={<>
      <Button tone="secondary" disabled={mutation.busy} onClick={()=>setRemovingOffer(null)}>Giữ lại gói</Button>
      {mutation.lastError instanceof ApiError&&mutation.lastError.code==='STALE_REVISION'
        ?<Button tone="secondary" disabled={mutation.busy} onClick={()=>{setRemovingOffer(null);mutation.clearError()}}>Xem gói mới nhất</Button>
        :<Button tone="danger" busy={mutation.busy} disabled={disabled} onClick={async()=>{
          const ok=await run(()=>cruisePackageApi.removeOffer(cruiseId,removingOffer.offer.id,removingOffer.offer.revision),'Đã gỡ gói khỏi chuyến. Mẫu gói và lịch sử được giữ nguyên.',{kind:'remove',offerId:removingOffer.offer.id})
          if(ok){setRemovingOffer(null);setSelectedOfferId(null)}
        }}>Gỡ gói khỏi chuyến</Button>}
    </>}>
      <p>Gỡ <strong>{removingOffer.template.version.name}</strong> khỏi chuyến này? Mẫu gói, lịch sử giá và chương trình dùng chung được giữ nguyên.</p>
      <p>Gói đang được sử dụng trong đặt chỗ hoặc hồ sơ chuyến sẽ không thể gỡ.</p>
      {mutation.feedback}
    </Modal>}
    {canManageTemplates && !isAsmWorkspace && (
      <PackageProgramWorkspace
        cruiseId={cruiseId}
        departure={data?.context.departureDatetime}
        arrival={data?.context.returnDatetime}
        open={programCheckOpen}
        onClose={() => setProgramCheckOpen(false)}
        onUpdated={latest => {
          setProgramUpdateMessage(
            latest.items.length === 0
              ? 'Đã bổ sung toàn bộ thành phần còn thiếu vào chương trình chuyến (các đề xuất boong đang chờ Quản lý tàu xác nhận).'
              : `Đã cập nhật chương trình chuyến; còn ${latest.items.length} thành phần chưa bổ sung.`,
          )
          refresh()
          onChanged()
        }}
      />
    )}
    {(!isAsmWorkspace || asmSection === 'addons') && (
      <CruisePackageAddons cruiseId={cruiseId} locked={Boolean(data && !data.context.canConfigure)} onChanged={onChanged}/>
    )}
  </section>
}


export function DepartureCruisePackages(props:DepartureCruisePackagesProps){const access=useSessionAccess();return <UnsavedForms><DepartureOffersWorkspace key={`${props.cruiseId}:${access.userId}:${access.roles.join(',')}:${access.permissions.join(',')}`} {...props}/></UnsavedForms>}




