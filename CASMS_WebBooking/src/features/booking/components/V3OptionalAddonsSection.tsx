import { Button, Loading, Notice, Panel } from '@/shared/ui'
import { approvedRoomPriceAmount, type AvailableCabin, type BookingPersonDraft } from '../api/real-booking-api'
import {
  isBundleSelectable,
  isOptionalInsuranceSelectable,
  updatePersonServiceBundle,
  type PublicBundleView,
  type PublicOptionalInsuranceAddon,
} from '../api/v3-addons-api'
import { financialMoney } from '../model/booking-financials'
import { cabinTypeName } from '../model/booking-presentation'
import { bookingWhen } from '../model/real-booking-view'
import styles from './V3OptionalAddons.module.css'

type Props = {
  cruiseId: string
  passengers: BookingPersonDraft[]
  cabins: AvailableCabin[]
  bundles: PublicBundleView[] | null
  bundlesLoading: boolean
  bundlesError: Error | null
  onRetryBundles: () => void
  insuranceAddons: PublicOptionalInsuranceAddon[] | null
  insuranceLoading: boolean
  insuranceError: Error | null
  onRetryInsurance: () => void
  errors?: Record<string, string>
  disabled?: boolean
  onUpdatePassenger: (index: number, updater: (person: BookingPersonDraft) => BookingPersonDraft) => void
}

export function V3OptionalAddonsSection({
  cruiseId,
  passengers,
  cabins,
  bundles,
  bundlesLoading,
  bundlesError,
  onRetryBundles,
  insuranceAddons,
  insuranceLoading,
  insuranceError,
  onRetryInsurance,
  errors = {},
  disabled = false,
  onUpdatePassenger,
}: Props) {
  const cabinMap = new Map(cabins.map(c => [c.cabinId, c]))
  const selectableBundles = (bundles ?? []).filter(b => isBundleSelectable(b, cruiseId))
  const selectableInsurance = (insuranceAddons ?? []).filter(a => isOptionalInsuranceSelectable(a, cruiseId))

  const groupedRooms: { cabinId: string; cabin: AvailableCabin | undefined; passengerIndexes: number[] }[] = []
  const roomIndex = new Map<string, number>()
  passengers.forEach((person, index) => {
    const key = person.cabinId || `unassigned-${index}`
    const existing = roomIndex.get(key)
    if (existing != null) {
      groupedRooms[existing].passengerIndexes.push(index)
    } else {
      roomIndex.set(key, groupedRooms.length)
      groupedRooms.push({
        cabinId: person.cabinId,
        cabin: person.cabinId ? cabinMap.get(person.cabinId) : undefined,
        passengerIndexes: [index],
      })
    }
  })

  const roomSubtotal = groupedRooms.reduce((sum, group) => {
    const price = approvedRoomPriceAmount(group.cabin)
    return sum + (price ?? 0)
  }, 0)

  const selectedBundlesTotal = passengers.reduce((sum, person) => {
    if (!person.servicePackageId) return sum
    const bundle = selectableBundles.find(b => b.packageId === person.servicePackageId)
    return sum + (bundle ? bundle.grossPrice : 0)
  }, 0)

  const selectedInsuranceCount = passengers.filter(person =>
    Boolean(person.optionalInsuranceSelectionId && selectableInsurance.some(a => a.selectionId === person.optionalInsuranceSelectionId)),
  ).length

  const hasAnyCatalog = selectableBundles.length > 0 || selectableInsurance.length > 0
  const hasAnyError = Boolean(bundlesError || insuranceError)
  const loading = bundlesLoading || insuranceLoading

  return (
    <Panel title="Gói dịch vụ & bảo hiểm bổ sung cho từng hành khách (tùy chọn)">
      <div className={styles.stack}>
        {loading && <Loading label="Đang tải danh mục gói dịch vụ và bảo hiểm bổ sung…" />}

        {bundlesError && (
          <Notice title="Chưa tải được danh mục gói dịch vụ bổ sung" tone="warning">
            <p>{bundlesError.message} Bạn vẫn có thể tiếp tục đặt phòng mà không chọn gói dịch vụ.</p>
            <Button tone="secondary" size="compact" autoWidth onClick={onRetryBundles}>Tải lại gói dịch vụ</Button>
          </Notice>
        )}

        {insuranceError && (
          <Notice title="Chưa tải được danh mục bảo hiểm bổ sung" tone="warning">
            <p>{insuranceError.message} Bạn vẫn có thể tiếp tục đặt phòng mà không chọn bảo hiểm bổ sung.</p>
            <Button tone="secondary" size="compact" autoWidth onClick={onRetryInsurance}>Tải lại bảo hiểm</Button>
          </Notice>
        )}

        {!loading && !hasAnyError && !hasAnyCatalog && (
          <p className={styles.roomMeta}>
            Hành trình này hiện chưa có gói dịch vụ bổ sung hoặc bảo hiểm bổ sung mở bán. Bạn có thể tiếp tục bước nhập thông tin hành khách.
          </p>
        )}

        {groupedRooms.some(g => g.cabinId) && (hasAnyCatalog || passengers.some(p => p.servicePackageId || p.optionalInsuranceSelectionId)) && (
          <>
            {groupedRooms.map((group, groupIdx) => {
              const cabin = group.cabin
              const roomPrice = approvedRoomPriceAmount(cabin)
              return (
                <section key={group.cabinId || groupIdx} className={styles.roomCard} aria-label={cabin ? `Phòng ${cabin.cabinNumber}` : `Nhóm phòng ${groupIdx + 1}`}>
                  <div className={styles.roomHeader}>
                    <div>
                      <h3 className={styles.roomTitle}>
                        {cabin ? `Phòng ${cabin.cabinNumber}` : 'Chưa chọn phòng'}
                      </h3>
                      <p className={styles.roomMeta}>
                        {cabin ? `${cabinTypeName(cabin.cabinType)} · ` : ''}
                        {group.passengerIndexes.length} hành khách — Giá của cả phòng, không phải giá mỗi hành khách.
                      </p>
                    </div>
                    {roomPrice != null && (
                      <span className={styles.roomPrice}>{financialMoney(roomPrice, 'VND')}</span>
                    )}
                  </div>

                  {group.passengerIndexes.map(pIndex => {
                    const person = passengers[pIndex]
                    const displayName = person.fullName.trim() || `Hành khách ${pIndex + 1}`
                    const selectedBundle = selectableBundles.find(b => b.packageId === person.servicePackageId)
                    const bundleError = errors[`person-${pIndex}-servicePackageId`]
                    const voucherError = errors[`person-${pIndex}-packageVoucherCode`]
                    const insuranceErrorMsg = errors[`person-${pIndex}-optionalInsuranceSelectionId`]

                    return (
                      <div key={pIndex} className={styles.passengerCard}>
                        <h4 className={styles.passengerName}>{displayName}</h4>

                        {selectableBundles.length > 0 && (
                          <div>
                            <p className={styles.groupHeading}>Gói dịch vụ bổ sung</p>
                            <div className={styles.optionList} role="radiogroup" aria-label={`Gói dịch vụ bổ sung cho ${displayName}`}>
                              <label className={`${styles.optionRow} ${!person.servicePackageId ? styles.optionRowSelected : ''}`}>
                                <input
                                  type="radio"
                                  className={styles.optionInput}
                                  name={`wb-v3-bundle-${pIndex}`}
                                  checked={!person.servicePackageId}
                                  disabled={disabled}
                                  onChange={() => onUpdatePassenger(pIndex, p => updatePersonServiceBundle(p, null))}
                                />
                                <span className={styles.optionBody}>
                                  <span className={styles.optionTitle}>Không chọn gói</span>
                                </span>
                                <span className={styles.optionPrice}>0 VND</span>
                              </label>

                              {selectableBundles.map(bundle => {
                                const selected = person.servicePackageId === bundle.packageId
                                const quotaText = bundle.quotaRemaining != null ? `Còn ${bundle.quotaRemaining} lượt` : null
                                return (
                                  <div key={bundle.packageId}>
                                    <label className={`${styles.optionRow} ${selected ? styles.optionRowSelected : ''}`}>
                                      <input
                                        type="radio"
                                        className={styles.optionInput}
                                        name={`wb-v3-bundle-${pIndex}`}
                                        checked={selected}
                                        disabled={disabled}
                                        onChange={() => onUpdatePassenger(pIndex, p => updatePersonServiceBundle(p, bundle))}
                                      />
                                      <span className={styles.optionBody}>
                                        <span className={styles.optionTitle}>
                                          {bundle.packageName}
                                          {quotaText ? ` (${quotaText})` : ''}
                                        </span>
                                        {bundle.description && <span className={styles.optionDesc}>{bundle.description}</span>}
                                        {!bundle.requiresVoucherCode && bundle.discountAmount != null && bundle.discountAmount > 0 && (
                                          <span className={styles.optionDesc}>
                                            Ưu đãi tự động: -{financialMoney(bundle.discountAmount, bundle.currency)} (còn {financialMoney(bundle.netPrice, bundle.currency)})
                                          </span>
                                        )}
                                      </span>
                                      <span className={styles.optionPrice}>{financialMoney(bundle.grossPrice, bundle.currency)}</span>
                                    </label>

                                    {selected && bundle.components.length > 0 && (
                                      <details className={styles.details}>
                                        <summary>Xem quyền lợi trong gói ({bundle.components.length})</summary>
                                        <div className={styles.detailsBody}>
                                          {bundle.components.map((comp, ci) => (
                                            <span key={comp.componentId ?? ci}>
                                              • {comp.resourceName}{comp.quantityLimit ? ` (tối đa ${comp.quantityLimit} lần)` : ''}
                                            </span>
                                          ))}
                                        </div>
                                      </details>
                                    )}
                                  </div>
                                )
                              })}
                            </div>

                            {selectedBundle && selectedBundle.requiresVoucherCode && (
                              <div className={styles.voucherBox}>
                                <label className={styles.voucherLabel} htmlFor={`person-${pIndex}-packageVoucherCode`}>
                                  Mã ưu đãi cho gói "{selectedBundle.packageName}" (tùy chọn)
                                </label>
                                <input
                                  id={`person-${pIndex}-packageVoucherCode`}
                                  type="text"
                                  maxLength={64}
                                  disabled={disabled}
                                  className={styles.voucherInput}
                                  placeholder="Nhập mã ưu đãi nếu có"
                                  value={person.packageVoucherCode ?? ''}
                                  aria-invalid={Boolean(voucherError)}
                                  onChange={event => {
                                    const value = event.target.value
                                    onUpdatePassenger(pIndex, p => ({ ...p, packageVoucherCode: value }))
                                  }}
                                />
                                <p className={styles.voucherHint}>
                                  Hệ thống sẽ chuẩn hóa chữ hoa và kiểm tra hiệu lực mã ưu đãi khi lập báo giá chính thức.
                                </p>
                                {voucherError && <p className={styles.fieldError} role="alert">{voucherError}</p>}
                              </div>
                            )}
                            {bundleError && <p className={styles.fieldError} role="alert">{bundleError}</p>}
                          </div>
                        )}

                        {selectableBundles.length > 0 && selectableInsurance.length > 0 && <hr className={styles.divider} />}

                        {selectableInsurance.length > 0 && (
                          <div>
                            <p className={styles.groupHeading}>Bảo hiểm bổ sung</p>
                            <div className={styles.optionList}>
                              {selectableInsurance.map(addon => {
                                const checked = person.optionalInsuranceSelectionId === addon.selectionId
                                const label = addon.planCode?.trim() || 'Phương án bảo hiểm bổ sung'
                                return (
                                  <div key={addon.selectionId}>
                                    <label className={`${styles.optionRow} ${checked ? styles.optionRowSelected : ''}`}>
                                      <input
                                        type="checkbox"
                                        className={styles.optionInput}
                                        checked={checked}
                                        disabled={disabled}
                                        onChange={event => {
                                          const nextId = event.target.checked ? addon.selectionId : undefined
                                          onUpdatePassenger(pIndex, p => ({ ...p, optionalInsuranceSelectionId: nextId }))
                                        }}
                                      />
                                      <span className={styles.optionBody}>
                                        <span className={styles.optionTitle}>
                                          Mã phương án: {label}
                                          {addon.policyReference ? ` · ${addon.policyReference}` : ''}
                                        </span>
                                        <span className={styles.optionDesc}>
                                          {addon.sumInsuredVnd != null ? `Số tiền bảo hiểm: ${financialMoney(addon.sumInsuredVnd, 'VND')} · ` : ''}
                                          Hiệu lực: {bookingWhen(addon.validFrom)} → {bookingWhen(addon.validTo)}
                                        </span>
                                        <span className={styles.optionDesc}>
                                          Đơn giá theo ngày — phí thực tế cho cả chuyến sẽ được tính chính thức tại bước báo giá.
                                        </span>
                                      </span>
                                      <span className={styles.optionPrice}>{financialMoney(addon.premiumPerPersonDayVnd, 'VND')} / người / ngày</span>
                                    </label>
                                    {(addon.coverageTerms || addon.exclusions) && (
                                      <details className={styles.details}>
                                        <summary>Phạm vi bảo hiểm &amp; điều khoản loại trừ</summary>
                                        <div className={styles.detailsBody}>
                                          {addon.coverageTerms && <span><strong>Phạm vi bảo hiểm:</strong> {addon.coverageTerms}</span>}
                                          {addon.exclusions && <span><strong>Điều khoản loại trừ:</strong> {addon.exclusions}</span>}
                                        </div>
                                      </details>
                                    )}
                                  </div>
                                )
                              })}
                            </div>
                            {insuranceErrorMsg && <p className={styles.fieldError} role="alert">{insuranceErrorMsg}</p>}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </section>
              )
            })}

            <div className={styles.summaryCard} aria-label="Tạm tính trước báo giá">
              <div className={styles.summaryRow}>
                <span>Giá phòng</span>
                <strong>{financialMoney(roomSubtotal, 'VND')}</strong>
              </div>
              <div className={styles.summaryRow}>
                <span>Gói dịch vụ đã chọn</span>
                <strong>{financialMoney(selectedBundlesTotal, 'VND')}</strong>
              </div>
              <div className={styles.summaryRow}>
                <span>Bảo hiểm bổ sung</span>
                <strong>
                  {selectedInsuranceCount > 0
                    ? `Đã chọn (${selectedInsuranceCount} hành khách) — tính theo ngày tại báo giá`
                    : 'Chưa chọn'}
                </strong>
              </div>
              <div className={styles.summaryTotal}>
                <span>Tạm tính phòng &amp; gói dịch vụ (chưa gồm thuế, phí, ưu đãi, bảo hiểm)</span>
                <strong>{financialMoney(roomSubtotal + selectedBundlesTotal, 'VND')}</strong>
              </div>
              <p className={styles.disclaimer}>
                Số tiền thực tế (bao gồm thuế, phí cảng và ưu đãi mã giảm giá) sẽ lấy từ báo giá chính thức của hệ thống; lựa chọn trên đây chưa tạo đặt chỗ.
              </p>
            </div>
          </>
        )}
      </div>
    </Panel>
  )
}
