import { useCallback, useState } from 'react'
import { useReadQuery } from '@/shared/api'
import { Badge, Button, Field, Loading, Notice, Panel } from '@/shared/ui'
import {
  fetchAvailableServiceBundles,
  fetchPublicOptionalInsuranceAddons,
  type PublicOptionalInsuranceAddon,
  type PublicServiceBundle,
} from '../api/public-sale-contract'
import type { BookingPersonDraft } from '../api/real-booking-api'
import { financialMoney } from '../model/booking-financials'
import { bookingWhen } from '../model/real-booking-view'
import styles from './BookingParty.module.css'

export function V3OptionalAddonsSection({
  cruiseId,
  passengers,
  disabled,
  onChangePassenger,
  onApplyBundleToAll,
}: {
  cruiseId: string
  passengers: readonly BookingPersonDraft[]
  disabled: boolean
  onChangePassenger: (index: number, patch: Partial<BookingPersonDraft>) => void
  onApplyBundleToAll: (bundle: PublicServiceBundle) => void
}) {
  const bundlesQuery = useReadQuery(
    `public-v3-service-bundles:${cruiseId}`,
    useCallback(signal => (cruiseId ? fetchAvailableServiceBundles(cruiseId, signal) : Promise.resolve([])), [cruiseId]),
  )
  const insuranceQuery = useReadQuery(
    `public-v3-optional-insurance:${cruiseId}`,
    useCallback(signal => (cruiseId ? fetchPublicOptionalInsuranceAddons(cruiseId, signal) : Promise.resolve([])), [cruiseId]),
  )
  const [pendingApplyBundleId, setPendingApplyBundleId] = useState<string | null>(null)

  const bundles: PublicServiceBundle[] = bundlesQuery.data ?? []
  const insurances: PublicOptionalInsuranceAddon[] = insuranceQuery.data ?? []

  return (
    <Panel title="Dịch vụ &amp; bảo hiểm bổ sung (Tùy chọn theo từng hành khách)">
      <div className={styles.section}>
        <p className={styles.muted}>
          Phòng là sản phẩm chính. Gói dịch vụ và bảo hiểm bổ sung hoàn toàn tùy chọn cho từng hành khách; giá chính thức sẽ được hệ thống tính lại ở bước Xác nhận.
        </p>

        {bundlesQuery.error && (
          <Notice title="Chưa tải được danh sách gói dịch vụ bổ sung" tone="warning">
            <p>{bundlesQuery.error.message}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={bundlesQuery.retry}>Tải lại gói dịch vụ</Button>
          </Notice>
        )}
        {insuranceQuery.error && (
          <Notice title="Chưa tải được danh sách bảo hiểm bổ sung" tone="warning">
            <p>{insuranceQuery.error.message}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={insuranceQuery.retry}>Tải lại bảo hiểm</Button>
          </Notice>
        )}

        {(bundlesQuery.loading || insuranceQuery.loading) && (
          <Loading label="Đang tải danh mục dịch vụ và bảo hiểm bổ sung…" />
        )}

        {!bundlesQuery.loading && bundles.length > 0 && (
          <div className={styles.section}>
            <p className={styles.choiceGroupLabel}>Gói dịch vụ bổ sung đang mở ({bundles.length} gói)</p>
            <div className={styles.reviewGuestGrid}>
              {bundles.map(bundle => {
                const soldOut = bundle.quotaRemaining <= 0
                const hasAutoDiscount = bundle.voucherType !== 'NONE' && !bundle.requiresVoucherCode && Number(bundle.discountAmount) > 0
                return (
                  <div key={bundle.packageId} className={styles.reviewGuestCard}>
                    <div className={styles.reviewGuestTop}>
                      <strong>{bundle.packageName}</strong>
                      <Badge
                        label={soldOut ? 'Hết suất' : `Còn ${bundle.quotaRemaining} suất · Rev ${bundle.commercialRevision}`}
                        tone={soldOut ? 'warning' : 'success'}
                      />
                    </div>
                    <p className={styles.muted}>
                      Giá niêm yết: {financialMoney(Number(bundle.grossPrice), bundle.currency)}
                      {hasAutoDiscount ? ` · Giá sau ưu đãi tự động: ${financialMoney(Number(bundle.netPrice), bundle.currency)}` : ''}
                      {bundle.requiresVoucherCode ? ' · Có hỗ trợ mã ưu đãi' : ''}
                    </p>
                    {bundle.components.length > 0 && (
                      <ul className={styles.muted} style={{ margin: '4px 0 0 18px', padding: 0 }}>
                        {bundle.components.map(c => (
                          <li key={c.componentKey}>
                            {c.resourceName} — tối đa {c.quantityLimit} {c.unitCode}
                          </li>
                        ))}
                      </ul>
                    )}
                    {passengers.length > 1 && !soldOut && !disabled && (
                      <div style={{ marginTop: '8px' }}>
                        {pendingApplyBundleId === bundle.packageId ? (
                          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                            <span className={styles.muted}>Áp dụng gói này cho cả {passengers.length} hành khách?</span>
                            <Button
                              size="compact"
                              autoWidth
                              onClick={() => {
                                onApplyBundleToAll(bundle)
                                setPendingApplyBundleId(null)
                              }}
                            >
                              Xác nhận áp dụng tất cả
                            </Button>
                            <Button tone="secondary" size="compact" autoWidth onClick={() => setPendingApplyBundleId(null)}>
                              Hủy
                            </Button>
                          </div>
                        ) : (
                          <Button
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={() => setPendingApplyBundleId(bundle.packageId)}
                          >
                            Áp dụng cho tất cả hành khách
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {!insuranceQuery.loading && insurances.length > 0 && (
          <div className={styles.section}>
            <p className={styles.choiceGroupLabel}>Bảo hiểm bổ sung tùy chọn ({insurances.length} gói)</p>
            <div className={styles.reviewGuestGrid}>
              {insurances.map(addon => (
                <div key={addon.selectionId} className={styles.reviewGuestCard}>
                  <div className={styles.reviewGuestTop}>
                    <strong>{addon.planCode}</strong>
                    <Badge label={`${financialMoney(Number(addon.premiumPerPersonDayVnd), 'VND')}/khách/ngày`} tone="info" />
                  </div>
                  <p className={styles.muted}>
                    Mức bảo hiểm: {financialMoney(Number(addon.sumInsuredVnd), 'VND')} · Hiệu lực {bookingWhen(addon.validFrom)} → {bookingWhen(addon.validTo)}
                  </p>
                  <details>
                    <summary className={styles.muted}>Quyền lợi &amp; loại trừ</summary>
                    <p className={styles.muted}><strong>Quyền lợi:</strong> {addon.coverageTerms}</p>
                    <p className={styles.muted}><strong>Loại trừ:</strong> {addon.exclusions || 'Không có ghi chú loại trừ.'}</p>
                  </details>
                </div>
              ))}
            </div>
          </div>
        )}

        {(bundles.length > 0 || insurances.length > 0) && (
          <div className={styles.section}>
            <p className={styles.choiceGroupLabel}>Lựa chọn theo từng hành khách</p>
            {passengers.map((person, index) => {
              const selectedBundle = bundles.find(b => b.packageId === person.servicePackageId) ?? null
              return (
                <div key={index} className={styles.reviewGuestCard}>
                  <div className={styles.reviewGuestTop}>
                    <strong>{person.fullName.trim() || `Hành khách ${index + 1}`}</strong>
                    {index === 0 && <span className={styles.leadTag}>Người đại diện</span>}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginTop: '8px' }}>
                    {bundles.length > 0 && (
                      <Field htmlFor={`person-${index}-servicePackageId`} label="Gói dịch vụ bổ sung (tùy chọn)">
                        <select
                          id={`person-${index}-servicePackageId`}
                          disabled={disabled}
                          value={person.servicePackageId ?? ''}
                          onChange={e => {
                            const nextId = e.target.value
                            const matched = bundles.find(b => b.packageId === nextId)
                            onChangePassenger(index, {
                              servicePackageId: nextId || undefined,
                              servicePackageRevision: matched ? matched.commercialRevision : undefined,
                              packageVoucherCode: nextId ? person.packageVoucherCode : undefined,
                            })
                          }}
                        >
                          <option value="">Không chọn gói dịch vụ</option>
                          {bundles.map(b => (
                            <option key={b.packageId} value={b.packageId} disabled={b.quotaRemaining <= 0}>
                              {b.packageName} ({financialMoney(Number(b.netPrice), b.currency)}{b.quotaRemaining <= 0 ? ' — Hết suất' : ''})
                            </option>
                          ))}
                        </select>
                      </Field>
                    )}

                    {selectedBundle && selectedBundle.requiresVoucherCode && (
                      <Field htmlFor={`person-${index}-packageVoucherCode`} label="Mã ưu đãi gói dịch vụ (nếu có)">
                        <input
                          id={`person-${index}-packageVoucherCode`}
                          disabled={disabled}
                          maxLength={64}
                          placeholder="Nhập mã ưu đãi"
                          value={person.packageVoucherCode ?? ''}
                          onChange={e => onChangePassenger(index, { packageVoucherCode: e.target.value })}
                        />
                      </Field>
                    )}

                    {insurances.length > 0 && (
                      <Field htmlFor={`person-${index}-optionalInsuranceSelectionId`} label="Bảo hiểm bổ sung (tùy chọn)">
                        <select
                          id={`person-${index}-optionalInsuranceSelectionId`}
                          disabled={disabled}
                          value={person.optionalInsuranceSelectionId ?? ''}
                          onChange={e => onChangePassenger(index, {
                            optionalInsuranceSelectionId: e.target.value || undefined,
                          })}
                        >
                          <option value="">Không chọn bảo hiểm bổ sung</option>
                          {insurances.map(addon => (
                            <option key={addon.selectionId} value={addon.selectionId}>
                              {addon.planCode} ({financialMoney(Number(addon.premiumPerPersonDayVnd), 'VND')}/khách/ngày)
                            </option>
                          ))}
                        </select>
                      </Field>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </Panel>
  )
}
