import { useState } from 'react'
import { useBookingModelRenderer } from './BookingModelIntegration'
import { Button, Field, Modal, Notice, Panel } from '@/shared/ui'
import type { CruisePackageCatalog, CabinSelectionMode } from '@/domain/cruise-package'
import type { AvailableCabin, BookingPersonDraft, BookingSaleMode } from '../api/real-booking-api'
import { useLiveBooking } from '../model/live-booking-context'
import { groupPassengers, personGroup } from '../model/booking-party'
import { eligibleCabins } from '../model/booking-cabin-selection'
import { bookingMoney, cabinTypeName } from '../model/booking-presentation'
import { BookingCabinChoices } from './BookingCabinChoices'
import type { BookingModelRenderer } from './BookingShipModel'
import type { BookingPackageOption } from './LiveBookingFields'
import { CustomerPackageDetails } from './CustomerPackageDetails'
import styles from './BookingParty.module.css'

const unitLabels: Record<string, string> = {
  SESSION: 'buổi',
  HOUR: 'giờ',
  DAY: 'ngày',
  NIGHT: 'đêm',
  PER_PERSON: 'khách',
  PERSON: 'khách',
  ITEM: 'món',
  UNIT: 'đơn vị',
  USE: 'lượt',
  TRIP: 'chuyến',
  MEAL: 'bữa',
  GLASS: 'ly',
  BOTTLE: 'chai',
  GB: 'GB',
}

function formatUnit(code?: string | null) {
  const normalized = (code ?? '').trim().toUpperCase()
  return normalized ? (unitLabels[normalized] ?? 'lượt') : 'lượt'
}

/** Presentation only: a cabin choice is not a reservation. Both views share eligibility. */
export function CruisePackageCabinSelection({ catalog, cabins, shipId, render, packages, cabinOnly = false, saleMode }: {
  catalog: CruisePackageCatalog; cabins: AvailableCabin[]; shipId?: string | null; render?: BookingModelRenderer; packages?: BookingPackageOption[] | null; cabinOnly?: boolean; saleMode?: BookingSaleMode
}) {
  const { draft, setDraft, errors, setErrors, personIds, setQuoteIntent } = useLiveBooking()
  const renderer = useBookingModelRenderer(), renderModel = render ?? renderer
  const [modelPerson, setModelPerson] = useState<number | null>(null)
  const [applyFrom, setApplyFrom] = useState<number | null>(null), [targets, setTargets] = useState<number[]>([])
  const groups = groupPassengers(draft.passengers)
  const isV3CabinOnly = saleMode ? saleMode === 'cabin-only' : cabinOnly
  const isLegacyCabinOnly = saleMode === 'legacy-cabin-only'
  const effectiveFareManaged = saleMode ? saleMode === 'fare' : (!isV3CabinOnly && catalog.fareManaged)
  function invalidateIncompatibleGroupCabin(nextPassengers: BookingPersonDraft[], groupKey: string) {
    const memberIndex = nextPassengers.findIndex(p => personGroup(p) === groupKey)
    if (memberIndex < 0) return nextPassengers
    const selectedCabinId = nextPassengers.find(p => personGroup(p) === groupKey && p.cabinId)?.cabinId ?? ''
    if (!selectedCabinId) return nextPassengers
    const stillEligible = eligibleCabins(cabins, nextPassengers, memberIndex, effectiveFareManaged ? catalog : null, { cabinOnly: isV3CabinOnly }).some(c => c.cabinId === selectedCabinId)
    if (stillEligible) return nextPassengers
    return nextPassengers.map(p => personGroup(p) === groupKey ? { ...p, cabinId: '' } : p)
  }
  function update(index: number, change: Partial<BookingPersonDraft>) {
    setDraft(d => {
      const targetGroup = personGroup(d.passengers[index])
      let nextPassengers = d.passengers.map((p, i) => i === index ? { ...p, ...change } : p)
      nextPassengers = invalidateIncompatibleGroupCabin(nextPassengers, targetGroup)
      return { ...d, passengers: nextPassengers }
    })
    setQuoteIntent(null)
    setErrors({})
  }
  function updateGroupMode(groupKey: string, modeValue: CabinSelectionMode) {
    setDraft(d => ({
      ...d,
      passengers: d.passengers.map(p => personGroup(p) === groupKey ? { ...p, cabinSelectionMode: modeValue, cabinId: '' } : p),
    }))
    setQuoteIntent(null)
    setErrors({})
  }
  function choices(index: number) { return eligibleCabins(cabins, draft.passengers, index, effectiveFareManaged ? catalog : null, { cabinOnly: isV3CabinOnly }) }
  function select(index: number, cabinId: string) {
    if (!choices(index).some(c => c.cabinId === cabinId)) return
    const key = personGroup(draft.passengers[index])
    setDraft(d => ({ ...d, passengers: d.passengers.map(p => personGroup(p) === key ? { ...p, cabinId } : p) }))
    setQuoteIntent(null)
    setErrors({})
  }
  return <div className={styles.section}>
    {isV3CabinOnly && <Notice title="Phòng độc lập — giá nguyên phòng" tone="info">Chuyến mở bán nguyên phòng bằng VND (tối đa 2 khách/phòng). Chọn phòng còn trống nguyên phòng; không yêu cầu chọn gói du thuyền.</Notice>}
    {isLegacyCabinOnly && <Notice title="Chỗ trong cabin — giá theo khách" tone="info">Chuyến mở bán chỗ trong cabin theo từng hành khách; không áp dụng gói du thuyền hoặc gói dịch vụ bán kèm.</Notice>}
    {effectiveFareManaged && !catalog.offers.length && <Notice title="Chưa có gói du thuyền khả dụng" tone="warning">Vui lòng chọn hành trình khác hoặc kiểm tra lại sau.</Notice>}
    {groups.map(group => <Panel key={group.key} title={`${group.label} · ${group.members.length} khách`}>
      <div className={styles.section}>
      {group.members.map(index => {
        const p = draft.passengers[index], fare = catalog.offers.find(o => o.selection.offerId === p.farePackageOfferId)?.selection
        return <section key={personIds[index] ?? index} className={styles.passengerConfigCard} aria-label={`Lựa chọn hành khách ${index + 1}`}>
          <div className={styles.passengerConfigHead}>
            <h3>{p.fullName || `Hành khách ${index + 1}`}</h3>
            {index === 0 && <span className={styles.leadTag}>Người đại diện</span>}
          </div>
          {effectiveFareManaged ? <>
            <div>
              <p className={styles.choiceGroupLabel}>Chọn gói du thuyền &amp; hạng cabin *</p>
              {catalog.offers.length > 0 && <div id={`person-${index}-farePackageOfferId`} tabIndex={-1} className={styles.offerPickGrid} role="group" aria-label={`Chọn gói du thuyền cho hành khách ${index + 1}`} aria-invalid={Boolean(errors[`person-${index}-farePackageOfferId`])}>
                {catalog.offers.map(o => {
                  const selected = p.farePackageOfferId === o.selection.offerId
                  const cabinLabel = cabinTypeName(o.selection.cabinType)
                  return <button
                    key={o.selection.offerId}
                    type="button"
                    className={`${styles.offerPickCard} ${selected ? styles.offerPickCardSelected : ''}`}
                    aria-pressed={selected}
                    onClick={() => update(index, {
                      farePackageOfferId: o.selection.offerId,
                      farePackagePriceRevisionId: o.selection.priceRevisionId,
                      tourPackageId: '',
                      cabinId: '',
                    })}
                  >
                    <span className={styles.offerPickMeta}>{cabinLabel}</span>
                    <strong>{o.selection.templateName}</strong>
                    <span className={styles.offerPickPrice}>
                      {bookingMoney(Number(o.selection.amount), o.currencyCode)} / khách
                    </span>
                  </button>
                })}
              </div>}
              {p.farePackageOfferId && !fare && <Notice title="Gói đã chọn cần kiểm tra lại" tone="warning">Vui lòng chọn một gói du thuyền khả dụng phía trên.</Notice>}
              {errors[`person-${index}-farePackageOfferId`] && <p className={styles.inlineError} role="alert">{errors[`person-${index}-farePackageOfferId`]}</p>}
            </div>
            {fare && (() => {
              const includedCount = fare.benefits.filter(b => b.inclusion === 'INCLUDED' || b.inclusion === 'LIMITED_INCLUDED').length
              return <details className={styles.benefitDrawer}><summary>Quyền lợi bao gồm trong gói ({includedCount})</summary><ul>{fare.benefits.map(b => <li key={b.sourceBenefitId}>{b.resourceName} · {b.inclusion === 'INCLUDED' ? 'Đã bao gồm' : b.inclusion === 'LIMITED_INCLUDED' ? `Đã bao gồm, giới hạn ${b.quantityLimit} ${formatUnit(b.serviceUnitCode)}` : b.inclusion === 'OPTIONAL' ? 'Tùy chọn' : 'Không bao gồm'}{b.requiresReservation && ' · Cần đăng ký riêng'}</li>)}</ul></details>
            })()}
            {fare && group.members.length > 1 && <Button tone="text" onClick={() => { setApplyFrom(index); setTargets([]) }}>Áp dụng cùng gói này cho khách khác trong phòng</Button>}
          </> : !isV3CabinOnly && !isLegacyCabinOnly ? <>
            <Field htmlFor={`person-${index}-tourPackageId`} label="Gói dịch vụ (tùy chọn)" error={errors[`person-${index}-tourPackageId`]}>
              <select id={`person-${index}-tourPackageId`} value={p.tourPackageId} disabled={!packages && !p.tourPackageId} onChange={e => update(index, { tourPackageId: e.target.value })}>
                <option value="">Không chọn gói</option>{packages?.map(pack => <option key={pack.id} value={pack.id} disabled={pack.currency !== draft.currency}>{pack.name} · {bookingMoney(pack.price, pack.currency)}</option>)}
              </select>
            </Field>
            {p.tourPackageId && <CustomerPackageDetails id={p.tourPackageId} passenger={index + 1} />}
          </> : null}
          {errors[`person-${index}-cabinGroupKey`] && <p id={`person-${index}-cabinGroupKey`} tabIndex={-1} role="alert">{errors[`person-${index}-cabinGroupKey`]}</p>}
        </section>
      })}
      {effectiveFareManaged && (() => {
        const groupLeadIndex = group.members[0]
        const groupMode = draft.passengers[groupLeadIndex]?.cabinSelectionMode
        const modeError = group.members.map(i => errors[`person-${i}-cabinSelectionMode`]).find(Boolean)
        return <div>
          <p className={styles.choiceGroupLabel}>Phương án phân bổ phòng cho {group.label} *</p>
          {group.members.length > 1 && <p className={styles.muted}>Áp dụng chung cho tất cả {group.members.length} hành khách ở {group.label.toLowerCase()}.</p>}
          <div id={`person-${groupLeadIndex}-cabinSelectionMode`} tabIndex={-1} className={styles.choiceCardGrid} role="group" aria-label={`Phương án phân bổ phòng cho ${group.label}`} aria-invalid={Boolean(modeError)}>
            {([
              ['PHYSICAL_CABIN', 'Tự chọn phòng', 'Tự chọn số phòng cụ thể từ danh sách phòng trống hoặc sơ đồ tàu 3D.'],
              ['CATEGORY_HOLD', 'Để OceVie bố trí phòng', 'OceVie sẽ bố trí phòng phù hợp theo hạng đã chọn sau khi đặt chỗ được xác nhận.'],
            ] as const).map(([modeValue, modeTitle, modeDesc]) => {
              const active = groupMode === modeValue
              return <button
                key={modeValue}
                type="button"
                className={`${styles.choiceCard} ${active ? styles.choiceCardActive : ''}`}
                aria-pressed={active}
                onClick={() => updateGroupMode(group.key, modeValue as CabinSelectionMode)}
              >
                <div className={styles.choiceCardHead}>
                  <span className={styles.choiceCardTitle}>{modeTitle}</span>
                  <span className={styles.choiceCardCheck} aria-hidden="true">✓</span>
                </div>
                <span className={styles.choiceCardDesc}>{modeDesc}</span>
              </button>
            })}
          </div>
          {modeError && <p className={styles.inlineError} role="alert">{modeError}</p>}
        </div>
      })()}
      {(() => {
        const physicalMemberIndex = group.members.find(i => !effectiveFareManaged || draft.passengers[i]?.cabinSelectionMode === 'PHYSICAL_CABIN')
        if (physicalMemberIndex !== undefined) {
          return <>
            <BookingCabinChoices cabinOnly={isV3CabinOnly} name={`person-${physicalMemberIndex}-cabinId`} cabins={choices(physicalMemberIndex)} selectedCabinId={draft.passengers[physicalMemberIndex].cabinId} onSelect={id => select(physicalMemberIndex, id)} error={group.members.map(i => errors[`person-${i}-cabinId`]).find(Boolean)} />
            {renderModel && shipId && <div><Button tone="secondary" onClick={() => setModelPerson(physicalMemberIndex)}>Mở 3D · {group.label}</Button></div>}
          </>
        }
        if (effectiveFareManaged && draft.passengers[group.members[0]]?.cabinSelectionMode === 'CATEGORY_HOLD') {
          return (
            <Notice title={`${group.label}: Đã chọn để OceVie bố trí phòng`} tone="info">
              Đây mới là lựa chọn dự kiến cho {group.label.toLowerCase()}, chưa phải giữ phòng thành công. Phòng chỉ được giữ sau khi bạn xem báo giá chính thức và xác nhận đặt chỗ. Nếu muốn tự chọn số phòng ngay, hãy chọn <strong>Tự chọn phòng</strong> phía trên.
            </Notice>
          )
        }
        return null
      })()}
      </div>
    </Panel>)}
    {modelPerson !== null && renderModel && shipId && <Modal title="Xem và chọn cabin trên tàu" large protectChanges={false} onClose={() => setModelPerson(null)} footer={<Button data-overlay-dismiss onClick={() => setModelPerson(null)}>Xong</Button>}>
      <p>Lựa chọn được cập nhật đồng thời trong danh sách cabin.</p>
      {renderModel({ shipId, cruiseId: draft.cruiseId, cabins: choices(modelPerson).map(c => ({ cabinId: c.cabinId, remainingCapacity: c.remainingCapacity })), selectedCabinId: draft.passengers[modelPerson]?.cabinId || undefined, onSelectCabin: id => select(modelPerson, id) })}
    </Modal>}
    {applyFrom !== null && <Modal title="Áp dụng cùng gói du thuyền" onClose={() => setApplyFrom(null)} footer={<><Button tone="secondary" data-overlay-dismiss onClick={() => setApplyFrom(null)}>Hủy</Button><Button disabled={!targets.length} onClick={() => {
      const source = draft.passengers[applyFrom]
      const groupKey = personGroup(source)
      setDraft(d => {
        const updated = d.passengers.map((p, i) => targets.includes(i) ? { ...p, farePackageOfferId: source.farePackageOfferId, farePackagePriceRevisionId: source.farePackagePriceRevisionId, cabinId: '', tourPackageId: '' } : p)
        return { ...d, passengers: invalidateIncompatibleGroupCabin(updated, groupKey) }
      })
      setQuoteIntent(null)
      setErrors({}); setApplyFrom(null)
    }}>Áp dụng cho {targets.length} khách</Button></>}>
      <div className={styles.section}>{groups.find(g => g.members.includes(applyFrom))?.members.filter(i => i !== applyFrom).map(i => <label className={styles.row} key={personIds[i]}><span>{draft.passengers[i].fullName || `Hành khách ${i + 1}`}</span><input type="checkbox" checked={targets.includes(i)} onChange={e => setTargets(ids => e.target.checked ? [...ids, i] : ids.filter(id => id !== i))} /></label>)}</div>
    </Modal>}
  </div>
}
