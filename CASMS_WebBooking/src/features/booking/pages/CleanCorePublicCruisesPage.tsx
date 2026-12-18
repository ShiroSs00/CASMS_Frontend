import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Badge, Button, Empty, Field, Loading, Notice, Panel } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  getPublicCruiseDetail,
  listPublicCruises,
  PUBLIC_SALE_STATE_LABELS,
  requestPublicCruiseQuote,
  resolvePublicCruiseCta,
  type PublicCruiseDetail,
  type PublicCruiseQuoteResponse,
  type PublicCruiseSummary,
} from '../api/clean-core-public-booking-api'

function formatVnd(amount: number | null): string {
  if (amount === null || !Number.isFinite(amount)) return 'Liên hệ'
  return `${Math.round(amount).toLocaleString('vi-VN')} ₫`
}

function formatDateIct(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d)
}

export function CleanCorePublicCruisesPage() {
  const navigate = useNavigate()
  const { cruiseId } = useParams<{ cruiseId?: string }>()

  const [cruises, setCruises] = useState<readonly PublicCruiseSummary[]>([])
  const [detail, setDetail] = useState<PublicCruiseDetail | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  const requestKey = `${cruiseId ?? 'list'}|${reloadTick}`
  const loading = settledKey !== requestKey

  // Quote inputs (preserved on recoverable quote rejection)
  const [packageId, setPackageId] = useState('')
  const [cabinTypeId, setCabinTypeId] = useState('')
  const [cabinQty, setCabinQty] = useState('1')
  const [passengerCount, setPassengerCount] = useState('2')
  const [quoting, setQuoting] = useState(false)
  const [quoteError, setQuoteError] = useState<string | null>(null)
  const [quote, setQuote] = useState<PublicCruiseQuoteResponse | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    if (cruiseId) {
      getPublicCruiseDetail({ cruiseId, signal: controller.signal })
        .then(res => {
          if (!controller.signal.aborted) {
            setDetail(res)
            setPackageId(prev => (prev && res.packages.some(p => p.id === prev) ? prev : res.packages[0]?.id ?? ''))
            setCabinTypeId(prev => (prev && res.cabinTypes.some(c => c.cabinTypeId === prev) ? prev : res.cabinTypes[0]?.cabinTypeId ?? ''))
            setError(null)
            setSettledKey(requestKey)
          }
        })
        .catch(err => {
          if (controller.signal.aborted) return
          if (err instanceof CleanCoreApiError && err.kind === 'abort') return
          setDetail(null)
          setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải thông tin chuyến du thuyền.')
          setSettledKey(requestKey)
        })
    } else {
      listPublicCruises({ signal: controller.signal })
        .then(list => {
          if (!controller.signal.aborted) {
            setCruises(list)
            setDetail(null)
            setError(null)
            setSettledKey(requestKey)
          }
        })
        .catch(err => {
          if (controller.signal.aborted) return
          if (err instanceof CleanCoreApiError && err.kind === 'abort') return
          setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách chuyến du thuyền.')
          setSettledKey(requestKey)
        })
    }
    return () => controller.abort()
  }, [cruiseId, requestKey])

  async function handleRequestQuote(e: FormEvent) {
    e.preventDefault()
    if (!detail || quoting) return
    const cta = resolvePublicCruiseCta(detail)
    if (!cta.canRequestQuote) return
    const qty = Number(cabinQty)
    const pax = Number(passengerCount)
    if (!packageId || !cabinTypeId || !Number.isInteger(qty) || qty < 1 || !Number.isInteger(pax) || pax < 1) {
      setQuoteError('Vui lòng chọn gói dịch vụ chung, hạng phòng và số lượng hợp lệ.')
      return
    }
    setQuoting(true)
    setQuoteError(null)
    try {
      const res = await requestPublicCruiseQuote({
        cruiseId: detail.id,
        body: {
          packageId,
          passengerCount: pax,
          cabinSelections: [{ cabinTypeId, quantity: qty }],
        },
      })
      setQuote(res)
    } catch (err) {
      setQuote(null)
      if (err instanceof CleanCoreApiError && (err.status === 409 || err.status === 422)) {
        setQuoteError('Điều kiện mở bán hoặc số phòng trống vừa thay đổi. Đã tải lại trạng thái mới nhất; lựa chọn của bạn vẫn được giữ nguyên.')
        setReloadTick(t => t + 1)
      } else {
        setQuoteError(err instanceof CleanCoreApiError ? err.message : 'Không thể lấy báo giá lúc này.')
      }
    } finally {
      setQuoting(false)
    }
  }

  return (
    <main style={{ maxWidth: 1120, margin: '0 auto', padding: '24px 16px 64px', display: 'grid', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0 }}>{cruiseId && detail ? detail.title : 'Khám phá chuyến du thuyền OceVie'}</h1>
          <p style={{ margin: '6px 0 0', color: 'var(--muted, #506777)' }}>
            {cruiseId
              ? 'Thông tin hải trình công bố, hạng phòng và gói dịch vụ chung cho hành khách.'
              : 'Danh sách các chuyến du thuyền công khai theo trạng thái mở bán thực tế.'}
          </p>
        </div>
        <Button type="button" tone="secondary" autoWidth onClick={() => navigate(cruiseId ? '/cruises' : '/')}>
          {cruiseId ? 'Quay lại danh sách chuyến' : 'Về trang chủ'}
        </Button>
      </div>

      {error && <Notice tone="error" title="Không thể tải dữ liệu">{error}</Notice>}
      {loading && <Loading label="Đang tải dữ liệu chuyến du thuyền…" />}

      {!loading && !cruiseId && (
        cruises.length === 0 ? (
          <Panel><Empty title="Hiện chưa có chuyến du thuyền nào được công bố" /></Panel>
        ) : (
          <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
            {cruises.map(c => {
              const cta = resolvePublicCruiseCta(c)
              return (
                <Panel key={c.id} title={c.title}>
                  <div style={{ display: 'grid', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <strong>{c.shipName}</strong>
                      <Badge
                        label={PUBLIC_SALE_STATE_LABELS[c.saleState] ?? c.saleState}
                        tone={c.sellable ? 'success' : 'neutral'}
                      />
                    </div>
                    <div style={{ fontSize: '0.88rem', color: 'var(--muted, #506777)' }}>
                      Khởi hành: <strong>{formatDateIct(c.departureAt)}</strong> · {c.durationDays} ngày {c.durationNights} đêm
                    </div>
                    <div style={{ fontSize: '0.88rem' }}>
                      Giá ước tính tối thiểu: <strong>{formatVnd(c.minimumEstimatedBookingPriceVnd)}</strong>
                    </div>
                    <Button type="button" tone={c.sellable ? 'primary' : 'secondary'} onClick={() => navigate(`/cruises/${c.id}`)}>
                      {c.sellable ? cta.label : 'Xem chi tiết hải trình'}
                    </Button>
                  </div>
                </Panel>
              )
            })}
          </div>
        )
      )}

      {!loading && cruiseId && detail && (() => {
        const cta = resolvePublicCruiseCta(detail)
        return (
          <div style={{ display: 'grid', gap: 20 }}>
            <Panel title={`Hải trình & trạng thái mở bán (${detail.code})`}>
              <div style={{ display: 'grid', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Badge label={PUBLIC_SALE_STATE_LABELS[detail.saleState]} tone={detail.sellable ? 'success' : 'neutral'} />
                  <span>Tàu: <strong>{detail.shipName}</strong></span>
                  <span>Khởi hành: <strong>{formatDateIct(detail.departureAt)}</strong> → <strong>{formatDateIct(detail.returnAt)}</strong></span>
                </div>
                {cta.reason && <Notice tone="info" title={cta.label}>{cta.reason}</Notice>}
                {detail.stops.length > 0 && (
                  <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>
                    {detail.stops.map(s => (
                      <li key={s.seq}>
                        <strong>{s.portName ?? s.portCode}</strong> ({s.portCode}) · Đến: {formatDateIct(s.arrivalAt)} · Rời: {formatDateIct(s.departureAt)}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </Panel>

            <Panel title="Lấy báo giá theo phòng & gói dịch vụ chung">
              {!cta.canRequestQuote ? (
                <Notice tone="info" title={cta.label}>
                  Chuyến du thuyền hiện chưa mở đặt chỗ. Bạn vẫn có thể tham khảo lịch trình công bố ở trên.
                </Notice>
              ) : (
                <form onSubmit={handleRequestQuote} noValidate style={{ display: 'grid', gap: 12 }}>
                  {quoteError && <Notice tone="error" title="Không thể lấy báo giá">{quoteError}</Notice>}
                  <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
                    <Field htmlFor="bk-pkg" label="Gói dịch vụ chung cho hành khách *">
                      <select id="bk-pkg" value={packageId} onChange={e => setPackageId(e.target.value)} disabled={quoting}>
                        {detail.packages.map(p => (
                          <option key={p.id} value={p.id}>{p.name} ({formatVnd(p.unitPriceVnd)}/khách)</option>
                        ))}
                      </select>
                    </Field>
                    <Field htmlFor="bk-cabin" label="Hạng phòng *">
                      <select id="bk-cabin" value={cabinTypeId} onChange={e => setCabinTypeId(e.target.value)} disabled={quoting}>
                        {detail.cabinTypes.map(c => (
                          <option key={c.cabinTypeId} value={c.cabinTypeId}>
                            {c.cabinTypeName} ({formatVnd(c.roomPriceVnd)} · còn {c.availableCabins} phòng)
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field htmlFor="bk-qty" label="Số phòng *">
                      <input id="bk-qty" type="number" min={1} value={cabinQty} onChange={e => setCabinQty(e.target.value)} disabled={quoting} />
                    </Field>
                    <Field htmlFor="bk-pax" label="Số hành khách *">
                      <input id="bk-pax" type="number" min={1} value={passengerCount} onChange={e => setPassengerCount(e.target.value)} disabled={quoting} />
                    </Field>
                  </div>
                  <div>
                    <Button type="submit" tone="primary" autoWidth busy={quoting}>
                      {quoting ? 'Đang tính báo giá…' : cta.label}
                    </Button>
                  </div>
                  {quote && (
                    <Notice tone="success" title="Báo giá tham khảo từ máy chủ">
                      Tổng tiền phòng: <strong>{formatVnd(quote.roomTotalVnd)}</strong> · Tổng gói dịch vụ: <strong>{formatVnd(quote.packageTotalVnd)}</strong> ·{' '}
                      <strong>Tổng cộng: {formatVnd(quote.totalVnd)}</strong>
                    </Notice>
                  )}
                </form>
              )}
            </Panel>
          </div>
        )
      })()}
    </main>
  )
}
