import { SourceDefinitionEditor } from './SourceDefinitionEditor'
import { useCallback, useEffect, useId, useRef, useState, type Ref, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { journeyTime, SHIP_TIME_ZONE } from '@/shared/lib/journey-time'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import {
  Icon,
  Badge,
  Button,
  ButtonLink,
  DataTable,
  Empty,
  Field,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
  Tabs,
  UnsavedForms,
  useFormChanges,
  useWorkspaceChange,
} from '@/shared/ui'
import { AdminShell } from '@/shared/ui/admin-shell'
import {
  cruisePackageApi,
  type BenefitInput,
  type CruisePackageTemplate,
  type CruisePackageVersion,
  type Inclusion,
  type CabinType,
  type ResourceType,
} from './api'
import styles from './TemplateWorkspace.module.css'
import { benefitQuantity, formatServiceUnitCode } from './benefit-copy'
import { lifecycle, resourceLabels, inclusionLabels } from './labels'
import { useCruisePackageMutation } from './useCruisePackageMutation'

function suggestCodeFromName(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
}

function StepIcon({ kind }: { kind:'info'|'cabin'|'benefit'|'plus'|'check'|'trash'|'spark' }) {
  const names={info:'info',cabin:'bedDouble',benefit:'gift',plus:'plus',check:'check',trash:'trash',spark:'clock'} as const
  return <Icon name={names[kind]} />
}

export function QueryState({ loading, error }: { loading: boolean; error: Error | null }) {
  return loading ? (
    <Loading label="Đang tải gói du thuyền…" />
  ) : error ? (
    <Notice title="Không tải được gói du thuyền" tone="error">
      <p>{error.message}</p>
    </Notice>
  ) : null
}

export function ResourceSelect({
  type,
  cruiseId,
  value,
  onChange,
  id,
  disabled = false,
  required = true,
  label,
  allowCreate = false,
  onSourcePending,
  onSourceOpen,
}: {
  type: ResourceType
  cruiseId?: string
  value: string
  onChange: (value: string, name?: string, unitCode?: string | null) => void
  id: string
  disabled?: boolean
  required?: boolean
  label?: string
  allowCreate?: boolean
  onSourcePending?: (pending: boolean) => void
  onSourceOpen?: (open: boolean) => void
}) {
  const actor = useSessionAccess()
  const query = useReadQuery(
    `fare-resources:${actor.userId}:${type}:${cruiseId ?? 'shared'}`,
    useCallback(signal => cruisePackageApi.resources(type, cruiseId, signal), [type, cruiseId]),
  )
  return (
    <>
      <Field htmlFor={id} label={label ?? (cruiseId ? 'Lần phục vụ trên chuyến' : 'Tham chiếu dùng chung')}>
        <select
          id={id}
          required={required}
          value={value}
          disabled={disabled || query.loading || Boolean(query.error) || query.data?.length === 0}
          onChange={e => {
            const item = query.data?.find(entry => entry.id === e.target.value)
            onChange(e.target.value, item?.name, item?.unitCode)
          }}
        >
          <option value="">Chọn {resourceLabels[type].toLocaleLowerCase('vi')}</option>
          {query.data?.map(item => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        {query.loading && <p className={styles.helper}>Đang tải danh mục…</p>}
        {query.error && (
          <>
            <p role="alert">{query.error.message}</p>
            <Button tone="text" onClick={query.retry}>
              Tải lại danh mục
            </Button>
          </>
        )}
        {query.data?.length === 0 && (
          <p className={styles.helper}>
            {cruiseId ? 'Chưa có lần phục vụ khả dụng trên chuyến.' : 'Danh mục chưa có nội dung phù hợp.'}
          </p>
        )}
      </Field>
      {allowCreate && !cruiseId && (
        <div className={styles.fullWidth}>
          <SourceDefinitionEditor
            key={type}
            type={type}
            onPendingChange={onSourcePending}
            onOpenChange={onSourceOpen}
            onCreated={(createdId, createdName) => {
              query.retry()
              onChange(createdId, createdName, null)
            }}
          />
        </div>
      )}
    </>
  )
}

function BenefitEditor({
  onAdd,
  disabled,
  onPendingChange,
}: {
  onAdd: (benefit: BenefitInput & { resourceName: string }) => boolean
  disabled: boolean
  onPendingChange: (pending: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<ResourceType>('ACTIVITY')
  const [resourceId, setResourceId] = useState('')
  const [resourceName, setResourceName] = useState('')
  const [inclusion, setInclusion] = useState<Inclusion | ''>('')
  const [limit, setLimit] = useState('')
  const [eligibility, setEligibility] = useState('')
  const [policyConfirmed, setPolicyConfirmed] = useState(true)
  const [serviceUnitCode, setServiceUnitCode] = useState<string | null>(null)
  const [sourcePending, setSourcePending] = useState(false)
  const [sourceOpen, setSourceOpen] = useState(false)
  const [reservation, setReservation] = useState('')
  const [showWindow, setShowWindow] = useState(false)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')

  const pending = Boolean(
    sourcePending || resourceId || eligibility || limit || start || end || inclusion || reservation,
  )
  useFormChanges(pending)
  useEffect(() => onPendingChange(pending), [pending, onPendingChange])

  const actor = useSessionAccess()
  const options = useReadQuery(`fare-benefit-usage-options:${actor.userId}`, cruisePackageApi.usageOptions)
  const included = inclusion === 'INCLUDED' || inclusion === 'LIMITED_INCLUDED'

  const targetPolicy: BenefitInput['usagePolicy'] =
    inclusion === 'INCLUDED' ? 'UNLIMITED' : inclusion === 'LIMITED_INCLUDED' ? 'LIMITED' : null
  const targetUnit: BenefitInput['usageUnit'] =
    !included ? null : type === 'SERVICE' ? 'SERVICE_UNIT' : 'PARTICIPATION'
  const canConfirmPolicy =
    included &&
    Boolean(
      targetPolicy &&
        targetUnit &&
        options.data?.usagePolicies.includes(targetPolicy) &&
        options.data?.usageUnits.includes(targetUnit) &&
        (type !== 'SERVICE' || Boolean(serviceUnitCode)),
    )
  const usagePolicy: BenefitInput['usagePolicy'] = canConfirmPolicy && policyConfirmed ? targetPolicy : null
  const usageUnit: BenefitInput['usageUnit'] = canConfirmPolicy && policyConfirmed ? targetUnit : null

  const validWindow = (!start && !end) || Boolean(start && end && Date.parse(start) < Date.parse(end))
  const validPolicy =
    !included ||
    (usagePolicy === (inclusion === 'INCLUDED' ? 'UNLIMITED' : 'LIMITED') &&
      Boolean(usageUnit) &&
      usageUnit === (type === 'SERVICE' ? 'SERVICE_UNIT' : 'PARTICIPATION') &&
      (type !== 'SERVICE' || Boolean(serviceUnitCode)))

  const missing = [
    !resourceId ? 'chọn nội dung từ danh mục' : null,
    !inclusion ? 'chọn chính sách áp dụng' : null,
    inclusion === 'LIMITED_INCLUDED' && (!Number.isSafeInteger(Number(limit)) || Number(limit) < 1)
      ? 'nhập số lượng nguyên lớn hơn 0'
      : null,
    !validPolicy ? 'xác nhận đơn vị ghi nhận hợp lệ' : null,
    !reservation || (included && reservation !== 'true') ? 'chọn yêu cầu đăng ký phù hợp' : null,
    !eligibility.trim() ? 'nhập điều kiện sử dụng' : null,
  ].filter(Boolean)

  function resetBenefit() {
    setInclusion('')
    setResourceId('')
    setResourceName('')
    setEligibility('')
    setLimit('')
    setPolicyConfirmed(true)
    setServiceUnitCode(null)
    setReservation('')
    setStart('')
    setEnd('')
    setShowWindow(false)
    setOpen(false)
  }

  if (!open && !pending) {
    return (
      <div className={styles.benefitTriggerBar}>
        <Button type="button" tone="secondary" autoWidth disabled={disabled} onClick={() => setOpen(true)}>
          <StepIcon kind="plus" />
          <span>Thêm quyền lợi đi kèm</span>
        </Button>
      </div>
    )
  }

  return (
    <Modal
      variant="drawer"
      large
      title="Thêm quyền lợi vào mẫu gói"
      description="Chọn dịch vụ, hoạt động hoặc tour mẫu và cấu hình điều kiện áp dụng."
      dirty={pending}
      onClose={resetBenefit}
    >
    <div className={styles.benefitBuilderBox}>
      <div className={styles.benefitBuilderHeader}>
        <div>
          <h4>Thêm quyền lợi đi kèm</h4>
        </div>
        {pending && <Badge label="Đang nhập quyền lợi" tone="warning" />}
      </div>

      <fieldset disabled={disabled} className={styles.benefitFields}>
        <legend className={styles.srOnly}>Cấu hình quyền lợi mới</legend>

        <div className={styles.fieldGrid}>
          <Field htmlFor="fare-benefit-type" label="Nhóm quyền lợi *">
            <select
              id="fare-benefit-type"
              value={type}
              onChange={e => {
                setType(e.target.value as ResourceType)
                setResourceId('')
                setResourceName('')
                setInclusion('')
                setPolicyConfirmed(true)
                setReservation('')
                setServiceUnitCode(null)
              }}
            >
              {Object.entries(resourceLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </Field>

          <ResourceSelect
            type={type}
            value={resourceId}
            onChange={(id, name, unit) => {
              setResourceId(id)
              setResourceName(name ?? '')
              setServiceUnitCode(unit ?? null)
              if (!inclusion) {
                setInclusion('INCLUDED')
                setReservation('true')
              }
            }}
            id="fare-benefit-resource"
            required={false}
            allowCreate
            onSourcePending={setSourcePending}
            onSourceOpen={setSourceOpen}
            label="Nội dung từ danh mục *"
          />
        </div>

        {resourceId && !sourceOpen && (
          <>
            <div className={styles.fieldGrid}>
              <Field htmlFor="fare-inclusion" label="Chính sách áp dụng *">
                <select
                  id="fare-inclusion"
                  value={inclusion}
                  onChange={e => {
                    const next = e.target.value as Inclusion
                    setInclusion(next)
                    setReservation(next === 'INCLUDED' || next === 'LIMITED_INCLUDED' ? 'true' : '')
                    setPolicyConfirmed(true)
                    setLimit('')
                  }}
                >
                  <option value="">Chọn cách áp dụng quyền lợi</option>
                  {Object.entries(inclusionLabels).map(([key, label]) => (
                    <option key={key} value={key}>
                      {key === 'INCLUDED'
                        ? 'Đã bao gồm · Không giới hạn số lượt'
                        : key === 'LIMITED_INCLUDED'
                          ? 'Bao gồm có giới hạn · Theo định mức số lượng'
                          : label}
                    </option>
                  ))}
                </select>
              </Field>

              {inclusion === 'LIMITED_INCLUDED' && (
                <Field
                  htmlFor="fare-benefit-limit"
                  label={type === 'SERVICE' ? 'Số đơn vị dịch vụ được cấp *' : 'Số lượt tham gia được cấp *'}
                  hint="Nhập số nguyên lớn hơn 0 (ví dụ: 1, 2)."
                >
                  <input
                    id="fare-benefit-limit"
                    type="number"
                    min="1"
                    step="1"
                    placeholder="Ví dụ: 1"
                    value={limit}
                    onChange={e => setLimit(e.target.value)}
                  />
                </Field>
              )}

              {!included && inclusion && (
                <Field htmlFor="fare-requires-reservation" label="Yêu cầu đăng ký sử dụng *">
                  <select
                    id="fare-requires-reservation"
                    value={reservation}
                    onChange={e => setReservation(e.target.value)}
                  >
                    <option value="">Chọn yêu cầu đăng ký</option>
                    <option value="true">Phải đăng ký hoạt động/tour hoặc gửi yêu cầu dịch vụ</option>
                    <option value="false">Không yêu cầu đăng ký trước</option>
                  </select>
                </Field>
              )}
            </div>

            <QueryState loading={options.loading} error={options.error} />
            {options.error && (
              <div className={styles.actions}>
                <Button tone="secondary" onClick={options.retry}>
                  Tải lại cấu hình sử dụng
                </Button>
              </div>
            )}

            {included && (
              <div className={styles.policyInfoBar}>
                <div className={styles.policyInfoMeta}>
                  <span>
                    <strong>Đơn vị ghi nhận:</strong>{' '}
                    {type === 'SERVICE'
                      ? formatServiceUnitCode(serviceUnitCode) || 'Dịch vụ chưa cấu hình đơn vị nguồn'
                      : '01 lượt tham gia / hành khách'}
                  </span>
                  <span>
                    <strong>Hình thức phục vụ:</strong> Khách đăng ký hoạt động/tour hoặc gửi yêu cầu dịch vụ trên chuyến
                  </span>
                </div>
                <label className={styles.usageConfirmation}>
                  <input
                    type="checkbox"
                    checked={Boolean(usagePolicy && usageUnit)}
                    disabled={options.loading || Boolean(options.error) || (type === 'SERVICE' && !serviceUnitCode)}
                    onChange={e => setPolicyConfirmed(e.target.checked)}
                  />
                  <span>
                    Xác nhận áp dụng{' '}
                    {inclusion === 'INCLUDED'
                      ? 'quyền lợi không giới hạn số lượt (có ghi nhận sử dụng)'
                      : 'quyền lợi giới hạn theo số lượng đã nhập'}{' '}
                    theo đúng đơn vị nguồn.
                  </span>
                </label>
              </div>
            )}

            <div className={styles.fullWidth}>
              <Field
                htmlFor="fare-benefit-eligibility"
                label="4. Điều kiện sử dụng hiển thị cho khách *"
              >
                <textarea
                  rows={2}
                  id="fare-benefit-eligibility"
                  maxLength={4000}
                  placeholder="Nhập điều kiện áp dụng của quyền lợi"
                  value={eligibility}
                  onChange={e => setEligibility(e.target.value)}
                />
              </Field>

            </div>

            <div className={styles.fullWidth}>
              <button
                type="button"
                className={styles.windowToggleBtn}
                aria-expanded={showWindow || Boolean(start || end)}
                onClick={() => setShowWindow(v => !v)}
              >
                <StepIcon kind="spark" />
                <span>
                  {showWindow || start || end
                    ? 'Ẩn giới hạn khung giờ sử dụng riêng'
                    : 'Thiết lập khung giờ sử dụng riêng (Tùy chọn — mặc định theo lịch vận hành trên chuyến)'}
                </span>
              </button>

              {(showWindow || Boolean(start || end)) && (
                <div className={styles.windowBox}>
                  <div className={styles.fieldGrid}>
                    <DateTime24Field
                      id="fare-usage-start"
                      label="Bắt đầu áp dụng"
                      value={start}
                      onChange={setStart}
                    />
                    <DateTime24Field
                      id="fare-usage-end"
                      label="Kết thúc áp dụng"
                      error={!validWindow ? 'Nhập đủ hai mốc; thời điểm kết thúc phải sau bắt đầu.' : undefined}
                      value={end}
                      onChange={setEnd}
                    />
                  </div>
                  <p className={styles.helper}>
                    Giờ nhập theo múi giờ {Intl.DateTimeFormat().resolvedOptions().timeZone}. Nếu để trống cả hai ô, hệ thống tự động dùng lịch hoạt động thực tế của chuyến.
                  </p>
                </div>
              )}
            </div>

            {missing.length > 0 && (
              <p className={styles.validationHint}>Cần hoàn tất trước khi thêm: {missing.join('; ')}.</p>
            )}

            <div className={styles.builderFooter}>
              <Button
                type="button"
                disabled={
                  !inclusion ||
                  options.loading ||
                  Boolean(options.error) ||
                  !validPolicy ||
                  !validWindow ||
                  !reservation ||
                  (included && reservation !== 'true') ||
                  !resourceId ||
                  !eligibility.trim() ||
                  (inclusion === 'LIMITED_INCLUDED' && (!Number.isSafeInteger(Number(limit)) || Number(limit) < 1))
                }
                onClick={() => {
                  const added = onAdd({
                    resourceType: type,
                    resourceId,
                    resourceName,
                    inclusion: inclusion as Inclusion,
                    quantityLimit: inclusion === 'LIMITED_INCLUDED' ? Number(limit) : null,
                    eligibility: eligibility.trim(),
                    usagePolicy: included ? usagePolicy : null,
                    usageUnit: included ? usageUnit : null,
                    serviceUnitCode: type === 'SERVICE' ? serviceUnitCode : null,
                    requiresReservation: reservation === 'true',
                    usageStartsAt: start ? new Date(start).toISOString() : null,
                    usageEndsAt: end ? new Date(end).toISOString() : null,
                  })
                  if (added) resetBenefit()
                }}
              >
                <StepIcon kind="check" />
                <span>Thêm vào danh sách quyền lợi</span>
              </Button>
              <Button type="button" tone="secondary" disabled={disabled} onClick={resetBenefit}>
                Hủy nhập quyền lợi
              </Button>
            </div>
          </>
        )}

        {!resourceId && (
          <div className={styles.builderFooter}>
            <Button type="button" tone="secondary" disabled={disabled} onClick={resetBenefit}>
              Đóng khung thêm quyền lợi
            </Button>
          </div>
        )}
      </fieldset>
    </div>
    </Modal>
  )
}

function versionContent(name: string, description: string, shipId: string, cabinTypes: CabinType[], benefits: BenefitInput[]) {
  return JSON.stringify({
    name,
    description,
    shipId,
    cabinTypes: [...cabinTypes].sort(),
    benefits: benefits
      .map(b => ({
        resourceType: b.resourceType,
        resourceId: b.resourceId,
        inclusion: b.inclusion,
        quantityLimit: b.quantityLimit,
        eligibility: b.eligibility,
        usagePolicy: b.usagePolicy,
        usageUnit: b.usageUnit,
        serviceUnitCode: b.serviceUnitCode,
        requiresReservation: b.requiresReservation,
        usageStartsAt: b.usageStartsAt ? Date.parse(b.usageStartsAt) : null,
        usageEndsAt: b.usageEndsAt ? Date.parse(b.usageEndsAt) : null,
      }))
      .sort((a, b) => (a.resourceType + a.resourceId).localeCompare(b.resourceType + b.resourceId)),
  })
}

function savedVersionContent(item: CruisePackageVersion) {
  return versionContent(
    item.version.name,
    item.version.description ?? '',
    item.version.sourceShipId ?? '',
    item.logicalCategoryReferences.flatMap(category => category.cabinType ? [category.cabinType] : []),
    item.benefits.map(b => ({
      resourceType: b.onboardActivityId ? 'ACTIVITY' : b.shoreExcursionId ? 'EXCURSION' : 'SERVICE',
      resourceId: b.onboardActivityId ?? b.shoreExcursionId ?? b.serviceId ?? '',
      inclusion: b.inclusion,
      quantityLimit: b.quantityLimit ?? null,
      eligibility: b.eligibility,
      usagePolicy: b.usagePolicy,
      usageUnit: b.usageUnit,
      serviceUnitCode: b.serviceUnitCode,
      requiresReservation: b.requiresReservation,
      usageStartsAt: b.usageStartsAt,
      usageEndsAt: b.usageEndsAt,
    })),
  )
}

function useShipCabinSelection(active: boolean) {
  const { userId } = useSessionAccess()
  const [shipId, setShipId] = useState('')
  const [types, setTypes] = useState<CabinType[]>([])
  const ships = useReadQuery(
    `fare-template-ships:${userId}:${active}`,
    useCallback(signal => active ? cruisePackageApi.shipOptions(signal) : Promise.resolve([]), [active]),
  )
  const ship = ships.data?.find(option => option.id === shipId)
  const cabins = useReadQuery(
    `fare-template-cabins:${userId}:${ship?.id ?? ''}`,
    useCallback(signal => ship ? cruisePackageApi.shipCabinTypes(ship.id, signal) : Promise.resolve([]), [ship]),
  )
  const staleTypes = cabins.data ? types.filter(type => !cabins.data?.some(option => option.type === type)) : []
  const valid = Boolean(ship && !cabins.loading && !cabins.error && types.length && !staleTypes.length)

  function setSource(id: string, cabinTypes: CabinType[] = []) {
    setShipId(id)
    setTypes(cabinTypes)
  }
  function toggle(type: CabinType, checked: boolean) {
    setTypes(values => checked ? (values.includes(type) ? values : [...values, type]) : values.filter(value => value !== type))
  }
  function selectAllAvailable() {
    if (!cabins.data) return
    setTypes(cabins.data.map(option => option.type))
  }
  function clearAll() {
    setTypes([])
  }
  function clearUnavailable() {
    setTypes(values => values.filter(value => !staleTypes.includes(value)))
  }

  function reload() {
    ships.retry()
    cabins.retry()
  }

  return {
    ship,
    shipId,
    types,
    valid,
    staleTypes,
    ships,
    cabins,
    setSource,
    toggle,
    selectAllAvailable,
    clearAll,
    clearUnavailable,
    reload,
  }
}

function ShipCabinSelection({
  selection,
  disabled,
}: {
  selection: ReturnType<typeof useShipCabinSelection>
  disabled: boolean
}) {
  const {
    ship,
    shipId,
    types,
    staleTypes,
    ships,
    cabins,
    setSource,
    toggle,
    selectAllAvailable,
    clearAll,
    clearUnavailable,
  } = selection

  const cabinOptions = cabins.data ?? []
  const totalShipCabins = cabinOptions.reduce((sum, item) => sum + item.count, 0)
  const totalShipCapacity = cabinOptions.reduce((sum, item) => sum + item.totalCapacity, 0)
  const validSelectedTypes = types.filter(type => !staleTypes.includes(type))
  const selectedCabinCount = cabinOptions
    .filter(item => validSelectedTypes.includes(item.type))
    .reduce((sum, item) => sum + item.count, 0)
  const allSelected = cabinOptions.length > 0 && validSelectedTypes.length === cabinOptions.length

  return (
    <div className={styles.cabinBuilderLayout}>
      <div className={styles.shipSelectorBox}>
        <Field
          htmlFor="fare-source-ship"
          label="Tàu áp dụng *"
          error={shipId && ships.data && !ship ? 'Tàu đã lưu không còn trong danh sách. Chọn tàu khác.' : undefined}
        >
          <select
            id="fare-source-ship"
            required
            value={ship?.id ?? ''}
            aria-invalid={Boolean(shipId && ships.data && !ship)}
            disabled={disabled || ships.loading || Boolean(ships.error) || !ships.data?.length}
            onChange={event => setSource(event.target.value)}
          >
            <option value="">Chọn tàu…</option>
            {ships.data?.map(option => (
              <option key={option.id} value={option.id}>
                {option.name}
                {option.code ? ` · ${option.code}` : ''}
                {option.totalCapacity != null ? ` (${option.totalCapacity.toLocaleString('vi-VN')} khách)` : ''}
              </option>
            ))}
          </select>
        </Field>

        {ship && !cabins.loading && !cabins.error && cabinOptions.length > 0 && (
          <div className={styles.shipInventorySummary} aria-label="Thông số cấu trúc phòng của tàu đã chọn">
            <div className={styles.shipInventoryFact}>
              <span>Tàu nguồn đã chọn</span>
              <strong>{ship.name}{ship.code ? ` (${ship.code})` : ''}</strong>
            </div>
            <div className={styles.shipInventoryFact}>
              <span>Hạng phòng hiện có</span>
              <strong>{cabinOptions.length} hạng phòng</strong>
            </div>
            <div className={styles.shipInventoryFact}>
              <span>Tổng cabin hành khách</span>
              <strong>{totalShipCabins.toLocaleString('vi-VN')} phòng</strong>
            </div>
            {(totalShipCapacity > 0 || ship.totalCapacity != null) && (
              <div className={styles.shipInventoryFact}>
                <span>Sức chứa cấu trúc</span>
                <strong>{(totalShipCapacity || ship.totalCapacity || 0).toLocaleString('vi-VN')} khách</strong>
              </div>
            )}
          </div>
        )}
      </div>

      {ships.loading && <Loading label="Đang tải danh sách tàu…" />}
      {ships.error && (
        <Notice title="Chưa tải được danh sách tàu" tone="error">
          <Button type="button" tone="secondary" onClick={ships.retry} disabled={disabled}>
            Tải lại danh sách tàu
          </Button>
        </Notice>
      )}
      {ships.data?.length === 0 && (
        <p role="status" className={styles.helper}>
          Chưa có tàu nào để áp dụng mẫu gói.
        </p>
      )}

      {ship && cabins.loading && <Loading label="Đang tải danh mục hạng phòng và cabin thực tế trên tàu…" />}
      {ship && cabins.error && (
        <Notice title="Chưa tải được hạng phòng trên tàu" tone="error">
          <Button type="button" tone="secondary" onClick={cabins.retry} disabled={disabled}>
            Tải lại hạng phòng
          </Button>
        </Notice>
      )}
      {ship && cabins.data?.length === 0 && (
        <Notice title="Tàu chưa khai báo cabin hành khách" tone="warning">
          <p role="status">
            Tàu <strong>{ship.name}</strong> hiện chưa có phòng hành khách trong sơ đồ boong. Hãy chọn tàu khác hoặc liên hệ Quản lý tàu để cập nhật danh mục cabin của tàu.
          </p>
        </Notice>
      )}

      {ship && cabinOptions.length > 0 && (
        <fieldset className={styles.shipCabinTypes} disabled={disabled}>
          <div className={styles.shipCabinHeaderBar}>
            <div>
              <legend>Hạng phòng áp dụng từ tàu {ship.name} *</legend>
            </div>
            <div className={styles.shipCabinBulkActions}>
              <span className={styles.helper}>
                Đã chọn {validSelectedTypes.length}/{cabinOptions.length} hạng ({selectedCabinCount} phòng)
              </span>
              {!allSelected && (
                <Button type="button" tone="secondary" size="compact" autoWidth disabled={disabled} onClick={selectAllAvailable}>
                  Chọn tất cả hạng của tàu
                </Button>
              )}
              {validSelectedTypes.length > 0 && (
                <Button type="button" tone="text" size="compact" autoWidth disabled={disabled} onClick={clearAll}>
                  Bỏ chọn
                </Button>
              )}
            </div>
          </div>

          <div className={styles.shipCabinRows}>
            {cabinOptions.map(option => {
              const checked = types.includes(option.type)
              const previewCabins = option.cabins.slice(0, 6)
              return (
                <div
                  key={option.type}
                  className={`${styles.shipCabinCard} ${checked ? styles.shipCabinCardChecked : ''}`}
                >
                  <label className={styles.shipCabinRow}>
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-describedby="fare-source-cabin-count"
                      onChange={event => toggle(option.type, event.target.checked)}
                    />
                    <div className={styles.shipCabinMainInfo}>
                      <div className={styles.shipCabinTitleLine}>
                        <span className={styles.shipCabinTitle}>{cabinTypeLabel(option.type)}</span>
                      </div>
                      {previewCabins.length > 0 && (
                        <span className={styles.shipCabinPreviewText}>
                          Cabin trên tàu:{' '}
                          {previewCabins
                            .map(c => `P.${c.cabinNumber} (${c.deckName} · ${c.capacity} khách)`)
                            .join(', ')}
                          {option.cabins.length > previewCabins.length
                            ? ` và ${option.cabins.length - previewCabins.length} phòng khác`
                            : ''}
                        </span>
                      )}
                    </div>
                    <div className={styles.shipCabinMetrics}>
                      <span className={styles.shipCabinCount}>{option.count.toLocaleString('vi-VN')} phòng</span>
                      {option.totalCapacity > 0 && (
                        <span className={styles.shipCabinCapacity}>
                          Tối đa {option.totalCapacity.toLocaleString('vi-VN')} khách
                        </span>
                      )}
                    </div>
                  </label>

                  {option.cabins.length > 0 && (
                    <details className={styles.shipCabinDetailDrawer}>
                      <summary>
                        Xem danh sách {option.cabins.length} cabin thực tế thuộc hạng {cabinTypeLabel(option.type)} trên tàu {ship.name}
                      </summary>
                      <ul className={styles.shipCabinChipGrid} aria-label={`Danh sách cabin ${cabinTypeLabel(option.type)}`}>
                        {option.cabins.map(cabin => (
                          <li key={`${option.type}-${cabin.deckName}-${cabin.cabinNumber}`} className={styles.shipCabinChip}>
                            <strong>Phòng {cabin.cabinNumber}</strong>
                            <span>{cabin.deckName} · {cabin.capacity} khách</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              )
            })}
          </div>
          <p className={styles.helper} role="status">
            Đã chọn {validSelectedTypes.length} hạng phòng ({selectedCabinCount} cabin thực tế trên tàu {ship.name}).
          </p>
        </fieldset>
      )}

      {ship && staleTypes.length > 0 && (
        <Notice title="Danh mục phòng trên tàu đã thay đổi" tone="warning">
          <p>{staleTypes.map(cabinTypeLabel).join(', ')} hiện không còn trong sơ đồ cabin của tàu.</p>
          <Button type="button" tone="secondary" onClick={clearUnavailable} disabled={disabled}>
            Bỏ hạng phòng không còn trên tàu
          </Button>
        </Notice>
      )}
    </div>
  )
}

type CompositionBenefit = BenefitInput & { resourceName:string }
function TemplateComposer({ name, description, selection, benefits, disabled, onName, onDescription, onBenefits, onPending, onError, codeField, nameRef, actions }: {
  name:string; description:string; selection:ReturnType<typeof useShipCabinSelection>; benefits:CompositionBenefit[]; disabled:boolean;
  onName:(value:string)=>void; onDescription:(value:string)=>void; onBenefits:(value:CompositionBenefit[])=>void;
  onPending:(value:boolean)=>void; onError:(value:string)=>void; codeField?:ReactNode; nameRef?:Ref<HTMLInputElement>; actions?:ReactNode
}) {
  const prefix = useId()
  const included = benefits.filter(item => item.inclusion === 'INCLUDED' || item.inclusion === 'LIMITED_INCLUDED')
  const optional = benefits.filter(item => item.inclusion === 'OPTIONAL')
  const excluded = benefits.filter(item => item.inclusion === 'NOT_INCLUDED')
  function benefitTable(rows:CompositionBenefit[],label:string) {
    return rows.length ? <DataTable label={label} headers={['Quyền lợi', 'Cách áp dụng', 'Giới hạn sử dụng', 'Điều kiện', 'Thao tác']}>
      {rows.map(benefit => <tr key={`${benefit.resourceType}:${benefit.resourceId}`}>
        <th scope="row">{benefit.resourceName}<small>{resourceLabels[benefit.resourceType]}</small></th>
        <td>{inclusionLabels[benefit.inclusion]}</td>
        <td>{benefit.quantityLimit != null ? benefitQuantity(benefit.quantityLimit,benefit) : 'Không ghi số lượt'}</td>
        <td>{benefit.eligibility && <p>{benefit.eligibility}</p>}
          <p>{benefit.requiresReservation === true ? 'Phải đăng ký / yêu cầu phục vụ' : benefit.requiresReservation === false ? 'Không cần đăng ký' : 'Chưa cấu hình đăng ký'}</p>
          {(benefit.usageStartsAt || benefit.usageEndsAt) && <small>Khoảng sử dụng: {benefit.usageStartsAt ? journeyTime(benefit.usageStartsAt, SHIP_TIME_ZONE) : 'Chưa có mốc bắt đầu'} – {benefit.usageEndsAt ? journeyTime(benefit.usageEndsAt, SHIP_TIME_ZONE) : 'Chưa có mốc kết thúc'} · Giờ Việt Nam</small>}
        </td>
        <td><Button tone="text" autoWidth disabled={disabled} aria-label={`Gỡ quyền lợi ${benefit.resourceName}`} onClick={()=>onBenefits(benefits.filter(row=>row.resourceType!==benefit.resourceType||row.resourceId!==benefit.resourceId))}>Gỡ</Button></td>
      </tr>)}
    </DataTable> : <p className={styles.helper}>Chưa có mục nào.</p>
  }
  return <div className={styles.composerWorkbench}>
    <nav className={styles.composerNavigation} aria-label="Nội dung mẫu gói">
      <a href={`#${prefix}-identity`}>Tên và mô tả</a>
      <a href={`#${prefix}-cabins`}>Tàu và hạng cabin</a>
      <a href={`#${prefix}-benefits`}>Quyền lợi bao gồm</a>
      <a href={`#${prefix}-optional`}>Dịch vụ mua thêm</a>
      <a href={`#${prefix}-editor`}>Thêm quyền lợi</a>
    </nav>
    <div className={styles.composerSections}>
      <section id={`${prefix}-identity`} className={styles.composerSection} aria-label="Tên và mô tả gói">
        <div className={styles.composerSectionHeading}><h3>Tên và mô tả gói</h3>{actions}</div>
        <Field htmlFor="fare-version-name" label="Tên gói hiển thị cho khách *"><input ref={nameRef} id="fare-version-name" required maxLength={200} value={name} disabled={disabled} onChange={event=>onName(event.target.value)}/></Field>
        {codeField}
        <Field htmlFor="fare-version-description" label="Mô tả"><textarea id="fare-version-description" rows={3} maxLength={10000} value={description} disabled={disabled} onChange={event=>onDescription(event.target.value)}/></Field>
      </section>
      <section id={`${prefix}-cabins`} className={styles.composerSection} aria-label="Tàu và hạng cabin">
        <h3>Tàu và hạng cabin</h3><ShipCabinSelection selection={selection} disabled={disabled}/>
      </section>
      <section id={`${prefix}-benefits`} className={styles.composerSection} aria-label="Quyền lợi bao gồm">
        <h3>Quyền lợi bao gồm</h3>{benefitTable(included,'Quyền lợi bao gồm trong mẫu gói')}
      </section>
      <section id={`${prefix}-optional`} className={styles.composerSection} aria-label="Quyền lợi tùy chọn">
        <h3>Dịch vụ mua thêm</h3>{benefitTable(optional,'Dịch vụ mua thêm của mẫu gói')}
        {excluded.length>0&&<><h4>Không bao gồm trong gói</h4>{benefitTable(excluded,'Quyền lợi không bao gồm')}</>}
      </section>
      <section id={`${prefix}-editor`} className={styles.composerSection} aria-label="Thêm quyền lợi">
        <h3>Thêm quyền lợi</h3>
        <BenefitEditor disabled={disabled} onPendingChange={onPending} onAdd={benefit=>{
          if(benefits.some(row=>row.resourceType===benefit.resourceType&&row.resourceId===benefit.resourceId)){onError('Quyền lợi này đã có trong bản soạn.');return false}
          onError('');onBenefits([...benefits,benefit]);return true
        }}/>
      </section>
    </div>
  </div>
}

function TemplateVersions({
  template,
  onChanged,
  readOnly,
}: {
  template: CruisePackageTemplate
  onChanged: () => void
  readOnly: boolean
}) {
  const access = useSessionAccess()
  const canWrite = access.roles.includes('ACTIVITY_SERVICE_MANAGER') && access.canDo('TOUR_PACKAGE_MANAGE') && access.has('SHIP_READ')
  const [epoch, setEpoch] = useState(0)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [benefits, setBenefits] = useState<(BenefitInput & { resourceName: string })[]>([])
  const [localError, setLocalError] = useState('')
  const [creating, setCreating] = useState(false)
  const [detailTab, setDetailTab] = useState<'overview' | 'benefits' | 'versions'>('overview')
  const [dismissedEmptyComposer, setDismissedEmptyComposer] = useState(false)
  const [benefitPending, setBenefitPending] = useState(false)
  const [publishId, setPublishId] = useState<string | null>(null)
  const editorHeading = useRef<HTMLHeadingElement>(null)
  const changeWorkspace = useWorkspaceChange()

  const clearDraft = () => {
    setName('')
    setDescription('')
    cabinSelection.setSource('')
    setBenefits([])
    setBenefitPending(false)
    setCreating(false)
    setDismissedEmptyComposer(true)
    setLocalError('')
  }

  const query = useReadQuery(
    `fare-versions:${access.userId}:${template.id}:${epoch}`,
    useCallback(signal => cruisePackageApi.versions(template.id, signal), [template.id]),
  )

  const isComposing =
    creating || (canWrite && Boolean(query.data && query.data.length === 0) && !dismissedEmptyComposer)
  const cabinSelection = useShipCabinSelection(isComposing && canWrite)

  useEffect(() => {
    if (isComposing) editorHeading.current?.focus()
  }, [isComposing])

  const refresh = () => {
    setEpoch(v => v + 1)
    onChanged()
  }

  const pendingVersion = useRef<
    { kind: 'create'; ids: string[]; content: string } | { kind: 'publish'; id: string } | null
  >(null)

  const mutation = useCruisePackageMutation(isComposing ? cabinSelection.reload : refresh, () => {
    if (isComposing) refresh()
  }, async () => {
    const operation = pendingVersion.current
    if (!operation) return false
    const versions = await cruisePackageApi.versions(template.id)
    if (operation.kind === 'publish') {
      return versions.some(v => v.version.id === operation.id && v.version.status === 'PUBLISHED')
    }
    const matches = versions.filter(
      v => !operation.ids.includes(v.version.id) && savedVersionContent(v) === operation.content,
    )
    if (matches.length !== 1) return false
    clearDraft()
    return true
  })

  const disabled =
    readOnly || mutation.busy || mutation.needsReview || query.loading || Boolean(query.error) || !query.data

  useFormChanges(
    Boolean(name || description || cabinSelection.shipId || benefits.length),
    mutation.busy,
  )

  const versions = query.data ?? []
  const current = versions.find(item => item.version.status === 'PUBLISHED')
  const drafts = versions
    .filter(item => item.version.status === 'DRAFT')
    .sort((left, right) => right.version.versionNumber - left.version.versionNumber)
  const history = versions
    .filter(item => item.version.status === 'SUPERSEDED')
    .sort((left, right) => right.version.versionNumber - left.version.versionNumber)

  const latestVersion = drafts[0] ?? current ?? history[0]
  const candidate = drafts.find(item => item.version.id === publishId)?.version
  const canPublish =
    canWrite && !disabled && Boolean(candidate?.sourceShipId && (!current || candidate.versionNumber > current.version.versionNumber))

  const prefillFromLatest = () => {
    if (!latestVersion) return
    setName(latestVersion.version.name)
    setDescription(latestVersion.version.description ?? '')
    cabinSelection.setSource(
      latestVersion.version.sourceShipId ?? '',
      latestVersion.logicalCategoryReferences.flatMap(category => category.cabinType ? [category.cabinType] : []),
    )
    setBenefits(
      latestVersion.benefits.map(b => ({
        resourceType: b.onboardActivityId ? 'ACTIVITY' : b.shoreExcursionId ? 'EXCURSION' : 'SERVICE',
        resourceId: b.onboardActivityId ?? b.shoreExcursionId ?? b.serviceId ?? '',
        resourceName: latestVersion.resourceNames[b.id] ?? 'Quyền lợi đã lưu',
        inclusion: b.inclusion,
        quantityLimit: b.quantityLimit ?? null,
        eligibility: b.eligibility,
        usagePolicy: b.usagePolicy,
        usageUnit: b.usageUnit,
        serviceUnitCode: b.serviceUnitCode,
        requiresReservation: b.requiresReservation,
        usageStartsAt: b.usageStartsAt,
        usageEndsAt: b.usageEndsAt,
      })),
    )
  }

  const publishVersion = () => {
    if (!candidate || !canPublish) return
    pendingVersion.current = { kind: 'publish', id: candidate.id }
    setPublishId(null)
    void mutation.run(
      () => cruisePackageApi.publishVersion(candidate.id, candidate.revision),
      `Phiên bản ${candidate.versionNumber} đã phát hành chính thức và sẵn sàng để gán vào chuyến khởi hành.`,
    )
  }

  return (
    <>
      {!isComposing && (
        <Panel className={styles.panel}>
          <div className={styles.sectionHeader}>
            <h2>{latestVersion?.version.name ?? `Mẫu gói ${template.code}`}</h2>
            {canWrite && (
              <Button
                id="fare-new-version"
                disabled={disabled || isComposing}
                aria-expanded={isComposing}
                aria-controls="fare-version-editor"
                onClick={() => {
                  prefillFromLatest()
                  setDismissedEmptyComposer(false)
                  setCreating(true)
                }}
              >
                <StepIcon kind="plus" />
                <span>Soạn phiên bản mới</span>
              </Button>
            )}
          </div>

          <QueryState loading={query.loading} error={query.error} />
          {mutation.feedback}
          {query.error && (
            <div className={styles.actions}>
              <Button tone="secondary" onClick={query.retry}>
                Tải lại phiên bản
              </Button>
            </div>
          )}
          {query.data?.length === 0 && (
            <Empty title="Mẫu gói này chưa có phiên bản nội dung">
              <p>Hãy soạn phiên bản đầu tiên để khai báo tên gói, hạng phòng và quyền lợi đi kèm.</p>
            </Empty>
          )}

          {query.data && query.data.length > 0 && (
            <>
              <Tabs
                id={`template-detail-${template.id}`}
                label="Chi tiết mẫu gói du thuyền"
                value={detailTab}
                onChange={setDetailTab}
                items={[
                  { key: 'overview', label: 'Tổng quan' },
                  { key: 'benefits', label: `Quyền lợi (${(current ?? latestVersion)?.benefits.length ?? 0})` },
                  { key: 'versions', label: `Phiên bản (${versions.length})` },
                ]}
              />

              {detailTab === 'overview' && (current ?? latestVersion) && (() => {
                const active = current ?? latestVersion!
                return (
                  <div className={styles.versionBody}>
                    <div className={styles.versionFacts}>
                      <div><h4>Mã mẫu</h4><p>{template.code}</p></div>
                      <div><h4>Phiên bản hiển thị</h4><p>Phiên bản {active.version.versionNumber} · {lifecycle[active.version.status]}</p></div>
                      <div><h4>Tàu áp dụng</h4><p>{active.sourceShipName ?? 'Mẫu lịch sử (chưa gắn tàu)'}</p></div>
                      <div>
                        <h4>Hạng cabin ({active.version.logicalCategories.length})</h4>
                        <p>{active.version.logicalCategories.length > 0 ? active.version.logicalCategories.map(cabinTypeLabel).join(', ') : 'Chưa khai báo'}</p>
                      </div>
                      {active.version.description && (
                        <div><h4>Mô tả</h4><p>{active.version.description}</p></div>
                      )}
                    </div>
                  </div>
                )
              })()}

              {detailTab === 'benefits' && (current ?? latestVersion) && (() => {
                const active = current ?? latestVersion!
                return active.benefits.length === 0 ? (
                  <Empty title="Phiên bản này chưa có quyền lợi đi kèm" />
                ) : (
                  <DataTable
                    label="Danh sách quyền lợi của mẫu gói"
                    headers={['Quyền lợi', 'Chính sách áp dụng', 'Định mức', 'Đăng ký trước', 'Điều kiện áp dụng']}
                  >
                    {active.benefits.map(b => (
                      <tr key={b.id}>
                        <th scope="row">{active.resourceNames[b.id] ?? b.id}</th>
                        <td>{inclusionLabels[b.inclusion]}</td>
                        <td>{b.quantityLimit != null ? benefitQuantity(b.quantityLimit, b) : 'Không giới hạn lượt'}</td>
                        <td>{b.requiresReservation === true ? 'Phải đăng ký' : b.requiresReservation === false ? 'Không cần đăng ký' : 'Chưa cấu hình'}</td>
                        <td>{b.eligibility}</td>
                      </tr>
                    ))}
                  </DataTable>
                )
              })()}

              {detailTab === 'versions' && (
                <>
                  {current && (
                    <section className={styles.versionSection} aria-label="Phiên bản hiện hành">
                      <div className={styles.versionSectionHeader}>
                        <h3>Phiên bản đang phát hành</h3>
                      </div>
                      <VersionCard item={current} />
                    </section>
                  )}

                  {drafts.length > 0 && (
                    <section className={styles.versionSection} aria-label="Bản nháp">
                      <div className={styles.versionSectionHeader}>
                        <h3>Bản nháp ({drafts.length})</h3>
                      </div>
                      {drafts.map(item => (
                        <VersionCard
                          key={item.version.id}
                          item={item}
                          onPublish={
                            canWrite && item.version.sourceShipId && (!current || item.version.versionNumber > current.version.versionNumber)
                              ? () => setPublishId(item.version.id)
                              : undefined
                          }
                          disabled={disabled}
                          supersededDraft={Boolean(current && item.version.versionNumber <= current.version.versionNumber)}
                        />
                      ))}
                    </section>
                  )}

                  {history.length > 0 && (
                    <section className={styles.versionSection} aria-label="Lịch sử phiên bản">
                      <div className={styles.versionSectionHeader}>
                        <h3>Lịch sử phiên bản trước ({history.length})</h3>
                      </div>
                      {history.map(item => (
                        <VersionCard key={item.version.id} item={item} />
                      ))}
                    </section>
                  )}
                </>
              )}
            </>
          )}

          {candidate && (
            <Modal
              title={`Phát hành phiên bản ${candidate.versionNumber}`}
              onClose={() => setPublishId(null)}
              footer={
                <>
                  <Button tone="secondary" onClick={() => setPublishId(null)}>
                    Quay lại
                  </Button>
                  <Button disabled={!canPublish} onClick={publishVersion}>
                    Phát hành phiên bản
                  </Button>
                </>
              }
            >
              <p>
                Phiên bản <strong>{candidate.versionNumber} ({candidate.name})</strong> sẽ trở thành phiên bản chính thức để cấu hình gói cho các chuyến khởi hành mới.
              </p>
              {current && (
                <p>
                  Các chuyến khởi hành đã gán phiên bản {current.version.versionNumber} trước đó vẫn tiếp tục giữ nguyên cấu hình cũ.
                </p>
              )}
            </Modal>
          )}
        </Panel>
      )}

      {canWrite && isComposing && (
        <Panel className={styles.panel} id="fare-version-editor">
          <header className={styles.editorHeading}>
            <div className={styles.editorTitleRow}>
              <h2 ref={editorHeading} tabIndex={-1}>
                {versions.length === 0
                  ? `Soạn nội dung gói (${template.code})`
                  : `Soạn phiên bản mới (${template.code})`}
              </h2>
            </div>
          </header>

          {mutation.feedback}

          <form
            noValidate
            aria-busy={mutation.busy}
            className={styles.versionForm}
            onSubmit={async e => {
              e.preventDefault()
              if (disabled || benefitPending) return
              setLocalError('')
              if (!cabinSelection.valid) return
              pendingVersion.current = {
                kind: 'create',
                ids: query.data?.map(v => v.version.id) ?? [],
                content: versionContent(name.trim(), description, cabinSelection.shipId, cabinSelection.types, benefits),
              }
              const ok = await mutation.run(
                () =>
                  cruisePackageApi.createVersion(template.id, {
                    expectedTemplateRevision: template.revision,
                    name: name.trim(),
                    description,
                    sourceShipId: cabinSelection.shipId,
                    cabinTypes: cabinSelection.types,
                    benefits: benefits.map(b => ({
                      resourceType: b.resourceType,
                      resourceId: b.resourceId,
                      inclusion: b.inclusion,
                      quantityLimit: b.quantityLimit,
                      eligibility: b.eligibility,
                      usagePolicy: b.usagePolicy,
                      usageUnit: b.usageUnit,
                      serviceUnitCode: b.serviceUnitCode,
                      requiresReservation: b.requiresReservation,
                      usageStartsAt: b.usageStartsAt,
                      usageEndsAt: b.usageEndsAt,
                    })),
                  }),
                'Đã lưu phiên bản nháp.',
              )
              if (ok) {
                clearDraft()
                document.getElementById('fare-new-version')?.focus()
              }
            }}
          >
            {localError && (
              <Notice title="Kiểm tra lại thông tin bản soạn" tone="error">
                <p>{localError}</p>
              </Notice>
            )}

            <TemplateComposer name={name} description={description} selection={cabinSelection} benefits={benefits} disabled={disabled}
              onName={setName} onDescription={setDescription} onBenefits={setBenefits} onPending={setBenefitPending} onError={setLocalError}
              actions={latestVersion&&!name&&<Button tone="secondary" autoWidth onClick={prefillFromLatest}>Sao chép phiên bản {latestVersion.version.versionNumber}</Button>} />

            <footer className={styles.formFooter}>
              <Button
                type="button"
                autoWidth
                tone="secondary"
                disabled={mutation.busy || mutation.needsReview}
                onClick={() => changeWorkspace(clearDraft)}
              >
                Quay lại
              </Button>
              <div className={styles.formFooterRight}>
                {benefitPending && (
                  <p className={styles.validationHint}>
                    Bạn đang nhập dở một quyền lợi. Hãy nhấn &quot;Thêm vào danh sách quyền lợi&quot; hoặc &quot;Hủy nhập quyền lợi&quot; trước khi lưu.
                  </p>
                )}
                <Button
                  autoWidth
                  type="submit"
                  disabled={
                    disabled || !name.trim() || !cabinSelection.valid || benefitPending
                  }
                >
                  {mutation.busy ? 'Đang lưu phiên bản nháp…' : 'Lưu phiên bản nháp'}
                </Button>
              </div>
            </footer>
          </form>
        </Panel>
      )}
    </>
  )
}

function UnifiedNewTemplateWizard({
  disabled: parentDisabled,
  existingTemplateIds,
  onCreated,
  onCancel,
}: {
  disabled: boolean
  existingTemplateIds: string[]
  onCreated: (templateId: string) => void
  onCancel: () => void
}) {
  const [code, setCode] = useState('')
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [benefits, setBenefits] = useState<(BenefitInput & { resourceName: string })[]>([])
  const [benefitPending, setBenefitPending] = useState(false)
  const [localError, setLocalError] = useState('')
  const cabinSelection = useShipCabinSelection(true)
  const nameInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    nameInput.current?.focus()
  }, [])

  const pendingAttempt = useRef<{ code: string; ids: string[]; content: string } | null>(null)
  const mutation = useCruisePackageMutation(
    cabinSelection.reload,
    undefined,
    async () => {
      const pending = pendingAttempt.current
      if (!pending) return false
      const rows = await cruisePackageApi.templates()
      const matches = rows.filter(row => row.code === pending.code && !pending.ids.includes(row.id))
      if (matches.length !== 1) return false
      const versions = await cruisePackageApi.versions(matches[0].id)
      if (!versions.some(version => savedVersionContent(version) === pending.content)) return false
      onCreated(matches[0].id)
      return true
    },
  )

  const disabled = parentDisabled || mutation.busy || mutation.needsReview
  useFormChanges(
    Boolean(code || name || description || cabinSelection.shipId || benefits.length),
    mutation.busy,
  )

  return (
    <Panel className={styles.panel} title="Tạo mẫu gói du thuyền">
      {mutation.feedback}
      {localError && (
        <Notice title="Kiểm tra lại thông tin mẫu gói" tone="error">
          <p>{localError}</p>
        </Notice>
      )}

      <form
        id="fare-template-create"
        noValidate
        aria-busy={mutation.busy}
        className={styles.versionForm}
        onSubmit={async e => {
          e.preventDefault()
          if (disabled || benefitPending) return
          const trimmedCode = code.trim()
          const trimmedName = name.trim()
          if (!trimmedCode) {
            setLocalError('Vui lòng nhập mã định danh mẫu gói (ví dụ: ROYAL-LUX).')
            document.getElementById('fare-template-code')?.focus()
            return
          }
          if (!trimmedName) {
            setLocalError('Vui lòng nhập tên gói du thuyền hiển thị cho hành khách.')
            document.getElementById('fare-version-name')?.focus()
            return
          }
          if (!cabinSelection.valid) return
          setLocalError('')
          pendingAttempt.current = {
            code: trimmedCode,
            ids: existingTemplateIds,
            content: versionContent(trimmedName, description, cabinSelection.shipId, cabinSelection.types, benefits),
          }

          await mutation.run(async () => {
            const created = await cruisePackageApi.createTemplateWithVersion(trimmedCode, {
              expectedTemplateRevision: 0,
              name: trimmedName,
              description,
              sourceShipId: cabinSelection.shipId,
              cabinTypes: cabinSelection.types,
              benefits: benefits.map(b => ({
                resourceType: b.resourceType,
                resourceId: b.resourceId,
                inclusion: b.inclusion,
                quantityLimit: b.quantityLimit,
                eligibility: b.eligibility,
                usagePolicy: b.usagePolicy,
                usageUnit: b.usageUnit,
                serviceUnitCode: b.serviceUnitCode,
                requiresReservation: b.requiresReservation,
                usageStartsAt: b.usageStartsAt,
                usageEndsAt: b.usageEndsAt,
              })),
            })

            onCreated(created.version.templateId)
          }, 'Đã khởi tạo mẫu gói và lưu phiên bản nháp đầu tiên.')
        }}
      >
        <TemplateComposer name={name} description={description} selection={cabinSelection} benefits={benefits} disabled={disabled}
          onName={nextName=>{setName(nextName);if(!codeManuallyEdited)setCode(suggestCodeFromName(nextName))}}
          onDescription={setDescription} onBenefits={setBenefits} onPending={setBenefitPending} onError={setLocalError}
          nameRef={nameInput} codeField={
              <Field
                htmlFor="fare-template-code"
                label="Mã định danh mẫu *"
                hint="Mã quản lý nội bộ ngắn gọn, viết hoa không dấu (ví dụ: ROYAL-3N2D)."
              >
                <input
                  id="fare-template-code"
                  required
                  maxLength={50}
                  placeholder="Ví dụ: ROYAL-LUX"
                  value={code}
                  disabled={disabled}
                  onChange={e => {
                    setCodeManuallyEdited(true)
                    const sanitized = e.target.value
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                      .replace(/đ/gi, 'd')
                      .toUpperCase()
                      .replace(/[^A-Z0-9_-]/g, '')
                    setCode(sanitized)
                  }}
                />
              </Field>
          } />

        <footer className={styles.formFooter}>
          <Button
            type="button"
            autoWidth
            tone="secondary"
            disabled={mutation.busy || mutation.needsReview}
            onClick={onCancel}
          >
            Hủy & về danh mục mẫu
          </Button>
          <div className={styles.formFooterRight}>
            {benefitPending && (
              <p className={styles.validationHint}>
                Hoàn tất hoặc hủy quyền lợi đang nhập trước khi lưu mẫu gói.
              </p>
            )}
            <Button
              autoWidth
              type="submit"
              disabled={
                disabled ||
                !code.trim() ||
                !name.trim() ||
                !cabinSelection.valid ||
                benefitPending
              }
            >
              {mutation.busy ? 'Đang khởi tạo mẫu gói…' : 'Tạo mẫu gói'}
            </Button>
          </div>
        </footer>
      </form>
    </Panel>
  )
}

function VersionCard({
  item,
  onPublish,
  disabled,
  supersededDraft,
}: {
  item: CruisePackageVersion
  onPublish?: () => void
  disabled?: boolean
  supersededDraft?: boolean
}) {
  const version = item.version
  return (
    <details className={styles.version} open={version.status === 'PUBLISHED' || version.status === 'DRAFT'}>
      <summary>
        <span className={styles.versionIdentity}>
          <strong>{version.name}</strong>
          <span>
            Phiên bản {version.versionNumber}, {version.logicalCategories.length} hạng phòng, {item.benefits.length} quyền lợi
          </span>
        </span>
        <Badge
          label={lifecycle[version.status]}
          tone={
            version.status === 'PUBLISHED' ? 'success' : version.status === 'DRAFT' ? 'warning' : 'neutral'
          }
        />
        <span className={styles.versionAction}>Chi tiết phiên bản</span>
      </summary>
      <div className={styles.versionBody}>
        <div className={styles.versionFacts}>
          {item.sourceShipName && <div><h4>Tàu áp dụng</h4><p>{item.sourceShipName}</p></div>}
          <div>
            <h4>Hạng phòng ({version.logicalCategories.length})</h4>
            {version.logicalCategories.length > 0 ? (
              <p>{version.logicalCategories.map(cabinTypeLabel).join(', ')}</p>
            ) : (
              <p>Chưa khai báo hạng phòng</p>
            )}
          </div>
          {version.description && (
            <div>
              <h4>Mô tả gói du thuyền</h4>
              <p>{version.description}</p>
            </div>
          )}
        </div>

        <div>
          <h4>Quyền lợi đi kèm ({item.benefits.length})</h4>
          {item.benefits.length === 0 && <p className={styles.helper}>Chưa có quyền lợi đi kèm.</p>}
          <ul className={styles.benefitList}>
            {item.benefits.map(b => (
              <li key={b.id}>
                <div>
                  <div className={styles.benefitRowHeader}>
                    <strong>{item.resourceNames[b.id] ?? 'Chưa đọc được tên quyền lợi'}</strong>
                    <Badge
                      label={
                        b.quantityLimit != null
                          ? `${inclusionLabels[b.inclusion]} · ${benefitQuantity(b.quantityLimit, b)}`
                          : inclusionLabels[b.inclusion]
                      }
                      tone={b.inclusion === 'INCLUDED' || b.inclusion === 'LIMITED_INCLUDED' ? 'success' : 'neutral'}
                    />
                  </div>
                  <p className={styles.helper}>Điều kiện: {b.eligibility}</p>
                  {(b.inclusion === 'INCLUDED' || b.inclusion === 'LIMITED_INCLUDED') && (
                    <dl className={styles.benefitFacts}>
                      <div>
                        <dt>Chính sách sử dụng</dt>
                        <dd>
                          {b.usagePolicy === 'UNLIMITED'
                            ? 'Không giới hạn'
                            : b.usagePolicy === 'LIMITED'
                              ? 'Có giới hạn định mức'
                              : 'Chưa cấu hình'}
                        </dd>
                      </div>
                      <div>
                        <dt>Đơn vị ghi nhận</dt>
                        <dd>
                          {b.usageUnit === 'PARTICIPATION'
                            ? 'Lượt tham gia / hành khách'
                            : formatServiceUnitCode(b.serviceUnitCode) || 'Chưa có đơn vị hỗ trợ'}
                        </dd>
                      </div>
                      <div>
                        <dt>Đăng ký sử dụng</dt>
                        <dd>
                          {b.requiresReservation === true
                            ? 'Phải đăng ký / yêu cầu phục vụ'
                            : b.requiresReservation === false
                              ? 'Không cần đăng ký'
                              : 'Chưa cấu hình'}
                        </dd>
                      </div>
                      {(b.usageStartsAt || b.usageEndsAt) && (
                        <div>
                          <dt>Khoảng sử dụng</dt>
                          <dd>
                            {b.usageStartsAt ? `${journeyTime(b.usageStartsAt, SHIP_TIME_ZONE)} (UTC+7)` : 'Chưa có mốc bắt đầu'}{' '}
                            đến {b.usageEndsAt ? `${journeyTime(b.usageEndsAt, SHIP_TIME_ZONE)} (UTC+7)` : 'Chưa có mốc kết thúc'}
                          </dd>
                        </div>
                      )}
                    </dl>
                  )}
                  {(b.inclusion === 'OPTIONAL' || b.inclusion === 'NOT_INCLUDED') && (
                    <p className={styles.helper}>
                      Không cấp quyền sử dụng miễn phí. Hành khách mua thêm theo gói dịch vụ bổ sung hợp lệ.
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>

        {onPublish && (
          <div className={styles.publishRow}>
            <div>
              <strong>Sẵn sàng đưa phiên bản {version.versionNumber} vào sử dụng?</strong>
              <p className={styles.helper}>
                Sau khi phát hành, phiên bản này có thể được chọn khi cấu hình gói du thuyền cho các chuyến khởi hành.
              </p>
            </div>
            <Button autoWidth disabled={disabled} onClick={onPublish}>
              <StepIcon kind="check" />
              <span>Phát hành phiên bản {version.versionNumber}</span>
            </Button>
          </div>
        )}
        {version.status === 'DRAFT' && !version.sourceShipId && (
          <p className={styles.helper}>Bản nháp này chưa có tàu nguồn. Soạn phiên bản mới để chọn tàu và hạng phòng trước khi phát hành.</p>
        )}
        {supersededDraft && <p className={styles.helper}>Bản nháp này cũ hơn phiên bản đang phát hành.</p>}
      </div>
    </details>
  )
}

export function CruisePackageTemplatePage() {
  return (
    <UnsavedForms>
      <TemplateWorkspace />
    </UnsavedForms>
  )
}

function TemplateWorkspace() {
  const access = useSessionAccess()
  const [searchParams] = useSearchParams()
  const rawReturnTo = searchParams.get('returnTo')
  const safeReturnTo = rawReturnTo && rawReturnTo.startsWith('/') && !rawReturnTo.startsWith('//') && !rawReturnTo.includes('\\') ? rawReturnTo : null
  const canWrite = access.roles.includes('ACTIVITY_SERVICE_MANAGER') && access.canDo('TOUR_PACKAGE_MANAGE') && access.has('SHIP_READ')
  const [epoch, setEpoch] = useState(0)
  const [selected, setSelected] = useState('')
  const [creatingTemplate, setCreatingTemplate] = useState(false)
  const [search, setSearch] = useState('')
  const [shipFilter, setShipFilter] = useState('')
  const pageHeading = useRef<HTMLDivElement>(null)
  const hasMounted = useRef(false)

  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true
      return
    }
    pageHeading.current?.focus()
  }, [selected, creatingTemplate])

  const switchWorkspace = useWorkspaceChange()
  const loadTemplates = useCallback((signal: AbortSignal) => cruisePackageApi.templates(signal), [])
  const query = useReadQuery(`fare-templates:${access.userId}:${epoch}`, loadTemplates)
  const refresh = () => setEpoch(v => v + 1)

  const template = query.data?.find(item => item.id === selected)
  const disabled = query.loading || Boolean(query.error) || !query.data
  const templates = query.data
  const showCatalog = !selected && !creatingTemplate

  const catalog = useReadQuery(
    `template-catalog:${access.userId}:${epoch}:${showCatalog}:${Boolean(templates)}`,
    useCallback(
      async signal => {
        const rows: Array<{
          item: CruisePackageTemplate
          versions: Awaited<ReturnType<typeof cruisePackageApi.versions>> | null
        }> = []
        if (!showCatalog || !templates) return rows
        for (let index = 0; index < templates.length && !signal.aborted; index += 6) {
          const batch = templates.slice(index, index + 6)
          const versions = await Promise.allSettled(batch.map(item => cruisePackageApi.versions(item.id, signal)))
          rows.push(
            ...batch.map((item, offset) => {
              const result = versions[offset]
              return { item, versions: result.status === 'fulfilled' ? result.value : null }
            }),
          )
        }
        return rows
      },
      [showCatalog, templates],
    ),
  )

  const shipChoices = Array.from(
    new Map(
      (catalog.data ?? []).flatMap(({ versions }) =>
        (versions ?? []).flatMap(entry =>
          entry.version.sourceShipId && entry.sourceShipName
            ? [[entry.version.sourceShipId, entry.sourceShipName] as const]
            : [],
        ),
      ),
    ).entries(),
  )

  const term = search.trim().toLocaleLowerCase('vi')
  const rows =
    catalog.data?.filter(({ item, versions }) => {
      if (shipFilter) {
        const published = versions?.find(entry => entry.version.status === 'PUBLISHED')
        const drafts = versions?.filter(entry => entry.version.status === 'DRAFT') ?? []
        const primaryVersion = published ?? drafts[0]
        if (shipFilter === '__LEGACY__') {
          if (primaryVersion?.version.sourceShipId) return false
        } else if (primaryVersion?.version.sourceShipId !== shipFilter) {
          return false
        }
      }
      if (!term) return true
      return (
        item.code.toLocaleLowerCase('vi').includes(term) ||
        versions?.some(
          ({ version, sourceShipName }) =>
            version.name.toLocaleLowerCase('vi').includes(term) ||
            (sourceShipName ?? '').toLocaleLowerCase('vi').includes(term),
        )
      )
    }) ?? []

  const pageTitle = creatingTemplate
    ? 'Tạo mẫu gói du thuyền mới'
    : template
      ? `Mẫu gói du thuyền (${template.code})`
      : 'Mẫu gói du thuyền'

  return (
    <AdminShell>
      <div className={styles.workspace}>
        <div ref={pageHeading} tabIndex={-1}>
          <PageHeader
            title={pageTitle}
            actions={
              selected || creatingTemplate ? (
                <Button
                  tone="secondary"
                  onClick={() =>
                    switchWorkspace(() => {
                      setSelected('')
                      setCreatingTemplate(false)
                    })
                  }
                >
                  ← Quay lại danh mục mẫu
                </Button>
              ) : (
                <>
                  {safeReturnTo && (
                    <ButtonLink tone="secondary" to={safeReturnTo}>
                      ← Quay lại
                    </ButtonLink>
                  )}
                  {canWrite && (
                    <Button
                      disabled={disabled}
                      aria-controls="fare-template-create"
                      onClick={() => setCreatingTemplate(true)}
                    >
                      <StepIcon kind="plus" />
                      <span>Tạo mẫu gói mới</span>
                    </Button>
                  )}
                </>
              )
            }
          />
        </div>

        <QueryState loading={query.loading} error={query.error} />
        {query.error && (
          <Button tone="secondary" onClick={query.retry}>
            Tải lại danh sách mẫu
          </Button>
        )}

        {showCatalog && !query.loading && !query.error && (
          <section className={styles.catalogWorkspace} aria-label="Mẫu gói du thuyền">
            <div className={styles.catalogToolbar}>
              <div className={styles.catalogFiltersGroup}>
                <div className={styles.catalogSearch}>
                  <Field htmlFor="fare-template-search" label="Tìm kiếm mẫu gói du thuyền">
                    <input
                      type="search"
                      id="fare-template-search"
                      value={search}
                      onChange={event => setSearch(event.target.value)}
                      placeholder="Nhập tên gói, mã mẫu hoặc tên tàu..."
                    />
                  </Field>
                </div>
                {shipChoices.length > 0 && (
                  <div className={styles.catalogFilterSelect}>
                    <Field htmlFor="fare-template-ship-filter" label="Lọc theo tàu áp dụng">
                      <select
                        id="fare-template-ship-filter"
                        value={shipFilter}
                        onChange={event => setShipFilter(event.target.value)}
                      >
                        <option value="">Tất cả tàu ({catalog.data?.length ?? 0})</option>
                        {shipChoices.map(([id, shipName]) => (
                          <option key={id} value={id}>
                            {shipName}
                          </option>
                        ))}
                        <option value="__LEGACY__">Mẫu lịch sử (chưa gắn tàu)</option>
                      </select>
                    </Field>
                  </div>
                )}
                {(search || shipFilter) && (
                  <div style={{ alignSelf: 'end' }}>
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setSearch('')
                        setShipFilter('')
                      }}
                    >
                      Xóa bộ lọc
                    </Button>
                  </div>
                )}
              </div>
              {catalog.data && (
                <span className={styles.helper}>
                  Hiển thị {rows.length} / {catalog.data.length} mẫu gói
                </span>
              )}
            </div>

            {catalog.loading && <Loading label="Đang tải phiên bản của các mẫu…" />}
            {catalog.data?.some(row => row.versions === null) && (
              <Notice tone="warning" title="Một số phiên bản chưa tải được">
                <Button tone="secondary" onClick={catalog.retry}>
                  Tải lại phiên bản
                </Button>
              </Notice>
            )}
            {catalog.data && !rows.length && (
              <Empty title={term || shipFilter ? 'Không tìm thấy mẫu phù hợp' : 'Chưa có mẫu gói du thuyền'}>
                <p>
                  {term || shipFilter
                    ? 'Thử tìm bằng tên gói, mã mẫu khác hoặc chọn lại bộ lọc tàu.'
                    : 'Nhấn "Tạo mẫu gói mới" để chọn tàu, hạng phòng và quyền lợi đi kèm.'}
                </p>
              </Empty>
            )}
            {rows.length > 0 && (
              <DataTable
                label="Danh mục mẫu gói du thuyền"
                headers={['Tên mẫu', 'Mã', 'Tàu áp dụng', 'Hạng cabin', 'Phiên bản', 'Trạng thái', 'Thao tác']}
              >
                {rows.map(({ item, versions }) => {
                  const published = versions?.find(entry => entry.version.status === 'PUBLISHED')
                  const drafts = versions?.filter(entry => entry.version.status === 'DRAFT') ?? []
                  const primaryVersion = published ?? drafts[0]
                  const name = primaryVersion?.version.name
                  const categories = primaryVersion?.version.logicalCategories ?? []
                  const shipName = primaryVersion?.sourceShipName

                  return (
                    <tr key={item.id}>
                      <th scope="row">
                        <Button
                          tone="text"
                          size="compact"
                          autoWidth
                          onClick={() => setSelected(item.id)}
                        >
                          {name || 'Chưa đặt tên thương mại'}
                        </Button>
                      </th>
                      <td><span className={styles.codePill}>{item.code}</span></td>
                      <td>
                        {shipName ? (
                          <strong>{shipName}</strong>
                        ) : primaryVersion ? (
                          <span className={styles.helper}>Mẫu lịch sử (chưa gắn tàu)</span>
                        ) : (
                          <span className={styles.helper}>—</span>
                        )}
                      </td>
                      <td>
                        {categories.length > 0
                          ? categories.map(cat => cabinTypeLabel(cat)).join(', ')
                          : <span className={styles.helper}>Chưa cấu hình</span>}
                      </td>
                      <td>
                        {primaryVersion
                          ? `Bản ${primaryVersion.version.versionNumber}${drafts.length > 0 && !published ? ' (Nháp)' : ''}`
                          : '—'}
                      </td>
                      <td>
                        {published ? (
                          <Badge label="Đã phát hành" tone="success" />
                        ) : versions ? (
                          <Badge label="Bản nháp" tone="warning" />
                        ) : (
                          'Chưa tải được'
                        )}
                      </td>
                      <td>
                        <Button
                          tone="text"
                          autoWidth
                          aria-label={`Mở mẫu ${item.code}`}
                          onClick={() => setSelected(item.id)}
                        >
                          {primaryVersion ? 'Chi tiết' : 'Soạn nội dung'}
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </DataTable>
            )}
          </section>
        )}

        {creatingTemplate && canWrite && (
          <UnifiedNewTemplateWizard
            disabled={disabled}
            existingTemplateIds={query.data?.map(row => row.id) ?? []}
            onCreated={createdId => {
              refresh()
              setSelected(createdId)
              setCreatingTemplate(false)
            }}
            onCancel={() => switchWorkspace(() => setCreatingTemplate(false))}
          />
        )}

        {template && (
          <TemplateVersions
            key={template.id}
            template={template}
            readOnly={disabled}
            onChanged={refresh}
          />
        )}
      </div>
    </AdminShell>
  )
}
