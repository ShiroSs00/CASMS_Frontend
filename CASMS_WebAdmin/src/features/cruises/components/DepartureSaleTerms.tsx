import { useCallback, useEffect, useRef } from 'react'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Button, Loading, Notice, Panel } from '@/shared/ui'
import { journeyTime } from '@/shared/lib/journey-time'
import { saleTermsApi } from '../api/sale-terms'
import { resolveCommercialFromCurrent } from '../model/commercial-terms'
import { CommercialChargeBreakdown } from './CommercialChargeBreakdown'
import styles from './DeparturePricingPolicy.module.css'

const historyStates = { MISSING: 'Chưa cấu hình', DRAFT: 'Bản nháp', PENDING_APPROVAL: 'Chờ duyệt', APPROVED: 'Đã duyệt', RETURNED: 'Cần chỉnh sửa' }
const historyLabels: Record<string, string> = {
  SAVE: 'Lưu bản nháp', SUBMIT: 'Gửi duyệt', APPROVE: 'Phê duyệt', RETURN: 'Trả về chỉnh sửa',
  FREEZE_CATALOG_WITH_PLAN: 'Chốt danh mục cùng hồ sơ',
}

type DepartureSaleTermsProps = {
  cruiseId: string; refreshKey: string | number; focusOnMount?: boolean
}

export function DepartureSaleTerms({ cruiseId, refreshKey, focusOnMount }: DepartureSaleTermsProps) {
  const access = useSessionAccess()
  const allowed = access.roles.includes('OPERATIONS_MANAGER') && access.has('CRUISE_PRICING_APPROVE')
  const key = `${access.userId}:${cruiseId}:${refreshKey}:${allowed}`
  const terms = useReadQuery('sale-terms:' + key, useCallback(signal => allowed ? saleTermsApi.readCurrent(cruiseId, signal) : Promise.resolve(null), [allowed, cruiseId]))
  const history = useReadQuery('sale-terms-history:' + key, useCallback(signal => allowed ? saleTermsApi.history(cruiseId, signal) : Promise.resolve(null), [allowed, cruiseId]))
  const section = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focusOnMount && allowed) {
      section.current?.focus({ preventScroll: true })
      section.current?.scrollIntoView({ block: 'start' })
    }
  }, [focusOnMount, allowed, cruiseId])
  if (!allowed) return null
  const data = terms.data
  return <section ref={section} id="departure-sale-terms" tabIndex={-1} aria-label="Điều kiện thương mại mở bán">
    <Panel className={styles.policy}
      title="Điều kiện thương mại mở bán (Thuế & Phí cảng)"
      subtitle="Thuế và phí cảng được lấy từ danh mục dùng chung, chốt khi phê duyệt hồ sơ chuyến.">
      {(terms.loading || terms.refreshing) && <Loading label="Đang tải điều kiện mở bán…"/>}
      {terms.error && <Notice tone="error" title="Chưa tải được điều kiện mở bán">{terms.error.message} <Button tone="secondary" onClick={terms.retry}>Tải lại điều kiện</Button></Notice>}
      {data && !terms.error && (
        <CommercialChargeBreakdown
          evidence={resolveCommercialFromCurrent(data)}
          allowOpsCatalogLinks
        />
      )}
      <details className={styles.review}>
        <summary>Lịch sử xét duyệt</summary>
        {(history.loading || history.refreshing) && <Loading label="Đang tải lịch sử…"/>}
        {history.error && <Notice tone="error" title="Chưa tải được lịch sử">{history.error.message} <Button tone="secondary" onClick={history.retry}>Tải lại lịch sử</Button></Notice>}
        {!history.error && history.data && (history.data.length ? <ul>{history.data.map((event, index) => {
          const snapshot = event.evidence.snapshot
          return <li key={`${event.recordedAt}:${index}`}>
            <section className={styles.review}>
              <h3>{historyLabels[event.action] ?? 'Cập nhật'} · Phiên bản {snapshot.revision}</h3>
              <p>{historyStates[snapshot.status]} · {journeyTime(event.recordedAt)}{event.actorId === access.userId ? ' · Bạn' : ''}</p>
              <CommercialChargeBreakdown
                evidence={resolveCommercialFromCurrent(snapshot, { context: 'historical' })}
                allowOpsCatalogLinks={false}
              />
              {event.evidence.reason && <p>Lý do: {event.evidence.reason}</p>}
            </section>
          </li>
        })}</ul> : <p>Chưa có lịch sử.</p>)}
      </details>
    </Panel>
  </section>
}
