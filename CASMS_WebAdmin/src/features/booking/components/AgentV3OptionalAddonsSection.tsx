import { useCallback } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { Button, Field, Loading, Notice, Panel } from '@/shared/ui'
import type { BookingPersonDraft } from '../api/real-booking-api'
import { bookingMoney } from '../model/booking-presentation'
import styles from './LiveBooking.module.css'

type AgentBundleOption = {
  packageId: string
  packageName: string
  currency: string
  netPrice: string | number
  commercialRevision: number
  quotaRemaining: number
  requiresVoucherCode: boolean
}

type AgentInsuranceOption = {
  selectionId: string
  planCode: string
  premiumPerPersonDayVnd: string | number
}

function decodeAgentBundles(raw: unknown, cruiseId: string): AgentBundleOption[] {
  if (!Array.isArray(raw)) throw new ApiError('Danh mục gói dịch vụ bổ sung không hợp lệ.', 502)
  return raw.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new ApiError('Gói dịch vụ bổ sung không hợp lệ.', 502)
    const row = item as Record<string, unknown>
    if (typeof row.packageId !== 'string' || !row.packageId || row.cruiseId !== cruiseId || typeof row.packageName !== 'string' || typeof row.commercialRevision !== 'number' || typeof row.quotaRemaining !== 'number') {
      throw new ApiError('Dữ liệu gói dịch vụ bổ sung chưa đầy đủ.', 502)
    }
    const voucherCode = typeof row.voucherCode === 'string' && row.voucherCode.trim() ? row.voucherCode.trim() : null
    return {
      packageId: row.packageId,
      packageName: row.packageName,
      currency: typeof row.currency === 'string' && row.currency ? row.currency : 'VND',
      netPrice: typeof row.netPrice === 'number' || typeof row.netPrice === 'string' ? row.netPrice : 0,
      commercialRevision: row.commercialRevision,
      quotaRemaining: row.quotaRemaining,
      requiresVoucherCode: row.voucherType !== 'NONE' && voucherCode !== null,
    }
  })
}

function decodeAgentInsurances(raw: unknown, cruiseId: string): AgentInsuranceOption[] {
  if (!Array.isArray(raw)) throw new ApiError('Danh mục bảo hiểm bổ sung không hợp lệ.', 502)
  return raw.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new ApiError('Gói bảo hiểm bổ sung không hợp lệ.', 502)
    const row = item as Record<string, unknown>
    if (typeof row.selectionId !== 'string' || !row.selectionId || row.cruiseId !== cruiseId || typeof row.planCode !== 'string' || !row.planCode.trim()) {
      throw new ApiError('Dữ liệu bảo hiểm bổ sung chưa đầy đủ.', 502)
    }
    return {
      selectionId: row.selectionId,
      planCode: row.planCode,
      premiumPerPersonDayVnd: typeof row.premiumPerPersonDayVnd === 'number' || typeof row.premiumPerPersonDayVnd === 'string' ? row.premiumPerPersonDayVnd : 0,
    }
  })
}

export function AgentV3OptionalAddonsSection({
  cruiseId,
  passengers,
  disabled,
  onChangePassenger,
}: {
  cruiseId: string
  passengers: readonly BookingPersonDraft[]
  disabled: boolean
  onChangePassenger: (index: number, patch: Partial<BookingPersonDraft>) => void
}) {
  const bundlesQuery = useReadQuery<AgentBundleOption[]>(
    `agent-v3-bundles:${cruiseId}`,
    useCallback(
      async signal => cruiseId
        ? decodeAgentBundles(await apiRequest<unknown>(`/cruise/${encodeURIComponent(cruiseId)}/service-packages/available`, { signal }), cruiseId)
        : [],
      [cruiseId],
    ),
  )
  const insuranceQuery = useReadQuery<AgentInsuranceOption[]>(
    `agent-v3-optional-insurance:${cruiseId}`,
    useCallback(
      async signal => cruiseId
        ? decodeAgentInsurances(await apiRequest<unknown>(`/cruise/${encodeURIComponent(cruiseId)}/insurance/optional-addons`, { signal }), cruiseId)
        : [],
      [cruiseId],
    ),
  )

  const bundles = bundlesQuery.data ?? []
  const insurances = insuranceQuery.data ?? []

  return (
    <Panel title="Gói dịch vụ &amp; bảo hiểm bổ sung (Tùy chọn theo khách)">
      <div className={styles.stack}>
        <p className={styles.helper}>
          Không tự chọn trước dịch vụ có phí. Xác nhận rõ với khách hàng trước khi thêm gói dịch vụ hoặc bảo hiểm bổ sung; giá chính thức sẽ do máy chủ tính khi tạo báo giá.
        </p>

        {bundlesQuery.error && (
          <Notice title="Chưa tải được danh mục gói dịch vụ bổ sung" tone="warning">
            <p>{bundlesQuery.error.message}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={bundlesQuery.retry}>Tải lại gói dịch vụ</Button>
          </Notice>
        )}
        {insuranceQuery.error && (
          <Notice title="Chưa tải được danh mục bảo hiểm bổ sung" tone="warning">
            <p>{insuranceQuery.error.message}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={insuranceQuery.retry}>Tải lại bảo hiểm</Button>
          </Notice>
        )}
        {(bundlesQuery.loading || insuranceQuery.loading) && (
          <Loading label="Đang tải danh mục dịch vụ và bảo hiểm bổ sung…" />
        )}

        {(bundles.length > 0 || insurances.length > 0) && passengers.map((person, index) => {
          const selectedBundle = bundles.find(b => b.packageId === person.servicePackageId) ?? null
          return (
            <div key={index} className={styles.fields}>
              <strong>{person.fullName.trim() || `Hành khách ${index + 1}`}</strong>
              {bundles.length > 0 && (
                <Field htmlFor={`agent-person-${index}-servicePackageId`} label="Gói dịch vụ bổ sung">
                  <select
                    id={`agent-person-${index}-servicePackageId`}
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
                        {b.packageName} ({bookingMoney(Number(b.netPrice), b.currency)} · còn {b.quotaRemaining} suất · Rev {b.commercialRevision})
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {selectedBundle?.requiresVoucherCode && (
                <Field htmlFor={`agent-person-${index}-packageVoucherCode`} label="Mã ưu đãi gói dịch vụ">
                  <input
                    id={`agent-person-${index}-packageVoucherCode`}
                    disabled={disabled}
                    maxLength={64}
                    placeholder="Nhập mã ưu đãi khách cung cấp"
                    value={person.packageVoucherCode ?? ''}
                    onChange={e => onChangePassenger(index, { packageVoucherCode: e.target.value })}
                  />
                </Field>
              )}
              {insurances.length > 0 && (
                <Field htmlFor={`agent-person-${index}-optionalInsuranceSelectionId`} label="Bảo hiểm bổ sung">
                  <select
                    id={`agent-person-${index}-optionalInsuranceSelectionId`}
                    disabled={disabled}
                    value={person.optionalInsuranceSelectionId ?? ''}
                    onChange={e => onChangePassenger(index, {
                      optionalInsuranceSelectionId: e.target.value || undefined,
                    })}
                  >
                    <option value="">Không chọn bảo hiểm bổ sung</option>
                    {insurances.map(addon => (
                      <option key={addon.selectionId} value={addon.selectionId}>
                        {addon.planCode} ({bookingMoney(Number(addon.premiumPerPersonDayVnd), 'VND')}/khách/ngày)
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
          )
        })}
      </div>
    </Panel>
  )
}
