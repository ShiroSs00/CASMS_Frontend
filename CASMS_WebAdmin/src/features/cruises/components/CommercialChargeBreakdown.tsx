import { useEffect, useRef, useState, type RefObject } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { journeyTime } from '@/shared/lib/journey-time'
import { Badge, ButtonLink, DataTable, Notice, RecordFacts } from '@/shared/ui'
import type { Charge, CurrentTerms, FeeLine, Resolution, Tax } from '../api/sale-terms'
import {
  COMMERCIAL_CONTEXT_TITLES,
  COMMERCIAL_EVENT_LABELS,
  COMMERCIAL_PASSENGER_LABELS,
  COMMERCIAL_SOURCE_LABELS,
  COMMERCIAL_STATUS_LABELS,
  COMMERCIAL_STATUS_TONES,
  COMMERCIAL_TRAFFIC_LABELS,
  blockerSummary,
  feeLineStableKey,
  formatCatalogDate,
  formatCommercialMoney,
  formatTaxRatePercent,
  safeSourceUrl,
  type CommercialEvidenceState,
} from '../model/commercial-terms'
import styles from './CommercialChargeBreakdown.module.css'

function useNarrowSurface(ref: RefObject<HTMLDivElement | null>, breakpoint = 760) {
  const [narrow, setNarrow] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 900 : false))
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const update = (width: number) => {
      if (width > 0) setNarrow(width < breakpoint)
    }
    update(node.getBoundingClientRect().width)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) update(entry.contentRect.width)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref, breakpoint])
  return narrow
}

function TaxPolicyBlock({
  tax,
  title,
  note,
}: {
  tax: Tax | null
  title: string
  note?: string
}) {
  if (!tax) {
    return (
      <div className={styles.policyCard}>
        <h4>{title}</h4>
        <p className={styles.subLine}>Chưa có chính sách thuế hợp lệ trong bản đối chiếu này.</p>
      </div>
    )
  }
  const href = safeSourceUrl(tax.data.sourceUrl)
  return (
    <div className={styles.policyCard}>
      <div className={styles.sectionHeader}>
        <h4>{title}</h4>
        <strong className={styles.payableValue}>{formatTaxRatePercent(tax.data.rate)}</strong>
      </div>
      {note && <p className={styles.subLine}>{note}</p>}
      <RecordFacts
        entries={[
          ['Chính sách thuế', `${tax.data.nameVi} (${tax.data.taxCode})`],
          ['Thuế suất', formatTaxRatePercent(tax.data.rate)],
          ['Thời hạn hiệu lực', `${formatCatalogDate(tax.data.effectiveFrom)} – ${formatCatalogDate(tax.data.effectiveTo)}${tax.data.effectiveTo ? ' (không bao gồm ngày kết thúc)' : ''}`],
          ['Ghi chú áp dụng', tax.data.applicabilityNote],
          [
            'Căn cứ pháp lý',
            href ? (
              <>
                {tax.data.sourceRef}{' '}
                (<a href={href} target="_blank" rel="noopener noreferrer">Xem nguồn</a>)
              </>
            ) : (
              tax.data.sourceRef
            ),
          ],
          ['Cập nhật lúc', journeyTime(tax.updatedAt)],
        ]}
      />
    </div>
  )
}

function FeeVatDisplay({ line }: { line: FeeLine }) {
  if (line.feeTaxAmount === null) return <span>Chưa đủ dữ liệu</span>
  const money = formatCommercialMoney(line.feeTaxAmount, line.tariff.data.currencyCode)
  if (line.tariff.data.vatIncluded) {
    return (
      <>
        <span>{money}</span>
        <p className={styles.subLine}>Đã gồm VAT trong biểu phí</p>
      </>
    )
  }
  return <span>{money}</span>
}

function FeeEvidenceDetails({ line }: { line: FeeLine }) {
  const href = safeSourceUrl(line.tariff.data.sourceUrl)
  return (
    <details className={styles.details}>
      <summary>Căn cứ &amp; hiệu lực biểu phí</summary>
      <div className={styles.detailsBody}>
        <RecordFacts
          entries={[
            ['Biểu phí', `${line.tariff.data.nameVi} (${line.tariff.data.feeCode})`],
            ['Loại nguồn', COMMERCIAL_SOURCE_LABELS[line.tariff.data.sourceKind]],
            ['VAT trong biểu phí', line.tariff.data.vatIncluded ? 'Đã bao gồm VAT' : 'Chưa bao gồm VAT'],
            ['Ngày áp dụng theo lượt', formatCatalogDate(line.effectiveOn)],
            ['Hiệu lực biểu phí', `${formatCatalogDate(line.tariff.data.effectiveFrom)} – ${formatCatalogDate(line.tariff.data.effectiveTo)}`],
            [
              'Căn cứ tham chiếu',
              href ? (
                <>
                  {line.tariff.data.sourceRef}{' '}
                  (<a href={href} target="_blank" rel="noopener noreferrer">Xem nguồn</a>)
                </>
              ) : (
                line.tariff.data.sourceRef
              ),
            ],
            ['Ghi chú áp dụng', line.tariff.data.applicabilityNote],
            ['Cập nhật lúc', journeyTime(line.tariff.updatedAt)],
          ]}
        />
      </div>
    </details>
  )
}

function LegacyTermsDisplay({
  terms,
  currency,
  context,
  density,
}: {
  terms: CurrentTerms
  currency?: string | null
  context: CommercialEvidenceState['context']
  density: 'full' | 'compact'
}) {
  const renderCharge = (charge: Charge | null, isTaxCharge: boolean) => {
    if (!charge) return 'Chưa có dữ liệu đã lưu'
    if (charge.applicability === 'NOT_APPLICABLE') return 'Không áp dụng'
    if (charge.value == null) return 'Chưa đủ dữ liệu'
    return isTaxCharge ? formatTaxRatePercent(charge.value) : formatCommercialMoney(charge.value, currency)
  }
  return (
    <div className={styles.root}>
      <Notice title="Dữ liệu điều khoản lịch sử (không có chi tiết danh mục V3)" tone="info">
        {context === 'historical' || context === 'approved'
          ? 'Hồ sơ này lưu điều khoản thuế và phí cảng theo cấu trúc cũ (legacy), không có bảng phân rã theo từng lượt cảng.'
          : 'Bản này lưu giá trị thuế và phí cảng đã ghi nhận trước khi áp dụng danh mục V3.'}
      </Notice>
      <RecordFacts
        entries={[
          ['Đơn vị tiền tệ', currency ?? 'Chưa xác định tiền tệ'],
          ['Thuế giá vé đã lưu', renderCharge(terms.tax, true)],
          ...(density === 'full' && terms.tax?.evidence ? [['Căn cứ thuế', terms.tax.evidence] as const] : []),
          ...(density === 'full' && terms.tax?.reason ? [['Lý do áp dụng thuế', terms.tax.reason] as const] : []),
          ['Phí cảng mỗi khách đã lưu', renderCharge(terms.portFee, false)],
          ...(density === 'full' && terms.portFee?.evidence ? [['Căn cứ phí cảng', terms.portFee.evidence] as const] : []),
          ...(density === 'full' && terms.portFee?.reason ? [['Lý do áp dụng phí cảng', terms.portFee.reason] as const] : []),
        ]}
      />
    </div>
  )
}

function FullCatalogBreakdown({
  catalog,
  status,
  allowOpsCatalogLinks,
  cabinMappingPresent,
}: {
  catalog: Resolution
  status: 'READY' | 'MISSING' | 'APPROVED'
  allowOpsCatalogLinks: boolean
  cabinMappingPresent?: boolean
}) {
  const surfaceRef = useRef<HTMLDivElement>(null)
  const isNarrow = useNarrowSurface(surfaceRef, 760)
  const totalDisplay = catalog.totalFeePerPassenger === null
    ? 'Chưa đủ dữ liệu xác định tổng phí cảng'
    : formatCommercialMoney(catalog.totalFeePerPassenger, catalog.currency)

  return (
    <div ref={surfaceRef} className={styles.root}>
      <div className={styles.summaryStrip}>
        <div className={styles.summaryBox}>
          <span className={styles.summaryLabel}>Thuế giá vé</span>
          <span className={styles.summaryValue}>{formatTaxRatePercent(catalog.tax?.data.rate)}</span>
          <p className={styles.summaryNote}>
            {catalog.tax ? catalog.tax.data.nameVi : 'Chưa có chính sách thuế hiệu lực'}
          </p>
        </div>
        <div className={styles.summaryBox}>
          <span className={styles.summaryLabel}>Tổng phí cảng mỗi khách</span>
          <span className={styles.summaryValue}>{totalDisplay}</span>
          <p className={styles.summaryNote}>
            {catalog.fees.length} lượt qua cảng · {COMMERCIAL_TRAFFIC_LABELS[catalog.trafficScope]} · {COMMERCIAL_PASSENGER_LABELS[catalog.passengerScope]} · {catalog.currency}
          </p>
        </div>
        {catalog.internalFeeTax && (
          <div className={styles.summaryBox}>
            <span className={styles.summaryLabel}>Thuế VAT phí nội bộ</span>
            <span className={styles.summaryValue}>{formatTaxRatePercent(catalog.internalFeeTax.data.rate)}</span>
            <p className={styles.summaryNote}>{catalog.internalFeeTax.data.nameVi}</p>
          </div>
        )}
      </div>

      <section className={styles.section} aria-label="Chi tiết thuế áp dụng">
        <TaxPolicyBlock tax={catalog.tax} title="Thuế giá vé" />
        {catalog.internalFeeTax && (
          <TaxPolicyBlock
            tax={catalog.internalFeeTax}
            title="Thuế VAT áp dụng cho phí quy ước nội bộ"
            note="Chính sách thuế riêng áp dụng cho các khoản phí cảng thuộc Quy ước nội bộ CASMS chưa bao gồm VAT theo kết quả đối chiếu từ máy chủ."
          />
        )}
      </section>

      <section className={styles.section} aria-label="Chi tiết phí cảng theo từng lượt">
        <div className={styles.sectionHeader}>
          <h4>Phí cảng theo từng lượt ({catalog.fees.length})</h4>
          <span className={styles.metaLine}>
            Tổng phí cảng mỗi khách: <strong>{totalDisplay}</strong>
          </span>
        </div>

        {catalog.fees.length === 0 ? (
          <p className={styles.subLine}>Chưa có dòng phí cảng nào được ghi nhận trong bản này.</p>
        ) : isNarrow ? (
          <div className={styles.feeCards} role="list" aria-label="Danh sách phí cảng theo từng lượt">
            {catalog.fees.map((line, index) => (
              <article key={feeLineStableKey(line, index)} role="listitem" className={styles.feeCard}>
                <div className={styles.feeCardHeader}>
                  <div>
                    <span className={styles.portTitle}>
                      Lượt {index + 1}: {line.portName}
                    </span>
                    <p className={styles.subLine}>
                      <span className={styles.monoCode}>{line.portCode}</span> · {COMMERCIAL_EVENT_LABELS[line.event]} · Ngày áp dụng {formatCatalogDate(line.effectiveOn)}
                    </p>
                  </div>
                  <Badge label={COMMERCIAL_SOURCE_LABELS[line.tariff.data.sourceKind]} tone="neutral" />
                </div>

                <dl className={styles.feeCardAmounts}>
                  <div>
                    <dt>Phí gốc</dt>
                    <dd>
                      {formatCommercialMoney(line.tariff.data.amount, line.tariff.data.currencyCode)}
                      <p className={styles.subLine}>{line.tariff.data.vatIncluded ? 'Đã gồm VAT' : 'Chưa gồm VAT'}</p>
                    </dd>
                  </div>
                  <div>
                    <dt>VAT bổ sung</dt>
                    <dd><FeeVatDisplay line={line} /></dd>
                  </div>
                  <div>
                    <dt>Tổng phải trả</dt>
                    <dd className={styles.payableValue}>
                      {formatCommercialMoney(line.payableAmount, line.tariff.data.currencyCode)}
                    </dd>
                  </div>
                </dl>

                <FeeEvidenceDetails line={line} />
              </article>
            ))}
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <DataTable
              label="Chi tiết phí cảng theo từng lượt"
              headers={['Cảng và lượt thu', 'Phí gốc', 'VAT bổ sung', 'Tổng phải trả']}
              numericColumns={[1, 2, 3]}
            >
              {catalog.fees.map((line, index) => (
                <tr key={feeLineStableKey(line, index)} data-fee-line-index={index}>
                  <th scope="row">
                    <span className={styles.portTitle}>
                      Lượt {index + 1}: {line.portName}
                    </span>
                    <p className={styles.subLine}>
                      <span className={styles.monoCode}>{line.portCode}</span> · {COMMERCIAL_EVENT_LABELS[line.event]} · Áp dụng {formatCatalogDate(line.effectiveOn)}
                    </p>
                    <p className={styles.subLine}>
                      {COMMERCIAL_SOURCE_LABELS[line.tariff.data.sourceKind]} · {line.tariff.data.vatIncluded ? 'Đã gồm VAT' : 'Chưa gồm VAT'}
                    </p>
                    <FeeEvidenceDetails line={line} />
                  </th>
                  <td data-numeric="true" className={styles.moneyCell}>
                    {formatCommercialMoney(line.tariff.data.amount, line.tariff.data.currencyCode)}
                  </td>
                  <td data-numeric="true" className={styles.moneyCell}>
                    <FeeVatDisplay line={line} />
                  </td>
                  <td data-numeric="true" className={`${styles.moneyCell} ${styles.payableValue}`}>
                    {formatCommercialMoney(line.payableAmount, line.tariff.data.currencyCode)}
                  </td>
                </tr>
              ))}
            </DataTable>
          </div>
        )}
      </section>

      {cabinMappingPresent && (
        <p className={styles.metaLine}>Hồ sơ đã gửi có đính kèm bằng chứng ánh xạ cabin.</p>
      )}

      {(catalog.blockers.length > 0 || status === 'MISSING') && (
        <section className={styles.section} aria-label="Cấu hình thương mại cần bổ sung">
          <h4>Cấu hình cần bổ sung ({catalog.blockers.length})</h4>
          {catalog.blockers.length === 0 ? (
            <p className={styles.subLine}>
              Thiếu cấu hình thuế hoặc phí cảng nhưng bản này chưa có chi tiết lý do cụ thể. Các công việc chuẩn bị khác vẫn có thể tiếp tục.
            </p>
          ) : (
            <ul className={styles.blockerList}>
              {catalog.blockers.map((blocker, index) => {
                const info = blockerSummary(blocker, allowOpsCatalogLinks)
                return (
                  <li key={`${blocker.code}:${blocker.portId ?? 'global'}:${blocker.event ?? 'none'}:${index}`} className={styles.blockerItem}>
                    <strong>{info.title}</strong>
                    <p>{blocker.reason}</p>
                    <p className={styles.blockerMeta}>
                      {blocker.portName || blocker.portCode
                        ? `${blocker.portName ?? 'Chưa xác minh tên cảng'}${blocker.portCode ? ` (${blocker.portCode})` : ''}`
                        : 'Phạm vi chung của hành trình'}
                      {' · '}
                      {blocker.event ? COMMERCIAL_EVENT_LABELS[blocker.event] : 'Không gắn một lượt cảng'}
                      {' · '}
                      Ngày đối chiếu: {formatCatalogDate(blocker.effectiveOn)}
                    </p>
                    {info.target && info.actionLabel && (
                      <div>
                        <ButtonLink to={info.target} tone="secondary" size="compact" autoWidth>
                          {info.actionLabel}
                        </ButtonLink>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}

export function CommercialChargeBreakdown({
  evidence,
  density = 'full',
  allowOpsCatalogLinks = false,
  heading,
}: {
  evidence: CommercialEvidenceState
  density?: 'full' | 'compact'
  allowOpsCatalogLinks?: boolean
  heading?: string
}) {
  const access = useSessionAccess()
  const canNavigateOpsCatalog = allowOpsCatalogLinks
    && access.roles.includes('OPERATIONS_MANAGER')
    && access.has('PORT_READ')

  const title = heading ?? COMMERCIAL_CONTEXT_TITLES[evidence.context]

  const metaParts: string[] = []
  if (evidence.revision != null) metaParts.push(`Phiên bản ${evidence.revision}`)
  if (evidence.recordedAt) metaParts.push(`Ghi nhận lúc ${journeyTime(evidence.recordedAt)}`)

  return (
    <section className={styles.root} aria-label={title} data-commercial-context={evidence.context} data-commercial-kind={evidence.kind}>
      <div className={styles.header}>
        <div className={styles.headerCopy}>
          <h3>{title}</h3>
          {metaParts.length > 0 && <p className={styles.metaLine}>{metaParts.join(' · ')}</p>}
        </div>
        {evidence.kind === 'catalog' && (
          <div className={styles.badgeWrap}>
            <Badge label={COMMERCIAL_STATUS_LABELS[evidence.status]} tone={COMMERCIAL_STATUS_TONES[evidence.status]} />
          </div>
        )}
        {evidence.kind === 'legacy' && (
          <div className={styles.badgeWrap}>
            <Badge label="Dữ liệu lịch sử" tone="neutral" />
          </div>
        )}
        {evidence.kind === 'malformed' && (
          <div className={styles.badgeWrap}>
            <Badge label="Chưa xác minh được dữ liệu" tone="warning" />
          </div>
        )}
      </div>

      {evidence.kind === 'malformed' && (
        <Notice title="Chưa xác minh được căn cứ danh mục" tone="warning">
          {evidence.message}
        </Notice>
      )}

      {evidence.kind === 'missing' && (
        <Notice title="Chưa có đầy đủ dữ liệu thương mại" tone="warning">
          {evidence.message}
        </Notice>
      )}

      {evidence.kind === 'legacy' && (
        <LegacyTermsDisplay
          terms={evidence.terms}
          currency={evidence.currency}
          context={evidence.context}
          density={density}
        />
      )}

      {evidence.kind === 'catalog' && density === 'compact' && (
        <div className={styles.compactSummary}>
          <RecordFacts
            entries={[
              ['Thuế giá vé', formatTaxRatePercent(evidence.catalog.tax?.data.rate)],
              ...(evidence.catalog.internalFeeTax
                ? [['Thuế VAT phí nội bộ', formatTaxRatePercent(evidence.catalog.internalFeeTax.data.rate)] as const]
                : []),
              [
                'Tổng phí cảng mỗi khách',
                evidence.catalog.totalFeePerPassenger === null
                  ? 'Chưa đủ dữ liệu xác định tổng phí cảng'
                  : formatCommercialMoney(evidence.catalog.totalFeePerPassenger, evidence.catalog.currency),
              ],
              [
                'Phạm vi & lượt cảng',
                `${COMMERCIAL_TRAFFIC_LABELS[evidence.catalog.trafficScope]} · ${evidence.catalog.fees.length} lượt cảng · ${evidence.catalog.currency}`,
              ],
            ]}
          />
          {evidence.catalog.blockers.length > 0 && (
            <Notice title={`Còn ${evidence.catalog.blockers.length} cấu hình cần bổ sung`} tone="warning">
              {evidence.catalog.blockers[0].reason}
            </Notice>
          )}
        </div>
      )}

      {evidence.kind === 'catalog' && density === 'full' && (
        <FullCatalogBreakdown
          catalog={evidence.catalog}
          status={evidence.status}
          allowOpsCatalogLinks={canNavigateOpsCatalog}
          cabinMappingPresent={evidence.cabinMappingPresent}
        />
      )}
    </section>
  )
}
