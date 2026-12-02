import { journeyTime } from '@/shared/lib/journey-time'
import { Badge, Button, Modal, Notice } from '@/shared/ui'
import { lifecycle } from '@/domain/cruise-package'
import type { OfferCandidate } from '../model/batch04-pagination'
import {
  formatCabinCategory,
  formatPackagePrice,
  groupPackageBenefits,
  type OfferDimensions,
} from '../model/fare-package-catalog'
import catalog from './PlanPackageCatalog.module.css'

export function FarePackageDetailDrawer({
  candidate,
  dimensions,
  editable,
  busy,
  onToggleSelect,
  onUseCurrentPrice,
  onClose,
}: {
  candidate: OfferCandidate
  dimensions: OfferDimensions
  editable: boolean
  busy: boolean
  onToggleSelect: (nextSelected: boolean) => void
  onUseCurrentPrice: () => void
  onClose: () => void
}) {
  const { product } = candidate
  const version = product.template.version
  const benefitGroups = groupPackageBenefits(product)
  const cabinLabel = formatCabinCategory(
    product.offer.logicalCategory,
    product.offer.proposedCabinType,
  )
  const sortedPrices = [...product.prices].sort((a, b) => b.revisionNumber - a.revisionNumber)

  return (
    <Modal
      variant="drawer"
      wide
      protectChanges={false}
      title={version.name}
      description={`${cabinLabel} · Phiên bản mẫu v${version.versionNumber}`}
      onClose={onClose}
      footer={
        <div className={catalog.drawerFooterActions}>
          <Button tone="secondary" autoWidth onClick={onClose}>
            Đóng
          </Button>
          <div className={catalog.cardActionGroup}>
            {dimensions.staleSelection && dimensions.canSelect && dimensions.currentApprovedPrice && (
              <Button
                tone="secondary"
                autoWidth
                disabled={!editable || busy}
                onClick={onUseCurrentPrice}
              >
                Cập nhật giá hiện tại ({formatPackagePrice(dimensions.currentApprovedPrice)})
              </Button>
            )}
            {dimensions.isSelected ? (
              <Button
                tone="secondary"
                autoWidth
                disabled={!editable || busy}
                onClick={() => onToggleSelect(false)}
              >
                Bỏ khỏi chuyến
              </Button>
            ) : (
              <Button
                tone="primary"
                autoWidth
                disabled={!editable || busy || !dimensions.canSelect}
                onClick={() => onToggleSelect(true)}
              >
                Thêm vào chuyến
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className={catalog.drawerContent}>
        {/* 1. Product Identity & Description */}
        <section className={catalog.drawerSection} aria-label="Thông tin sản phẩm">
          <h3 className={catalog.drawerSectionTitle}>Thông tin gói thương mại</h3>
          {version.description ? (
            <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.6, color: 'var(--fg, #0b2a4a)' }}>
              {version.description}
            </p>
          ) : (
            <p className={catalog.emptyBenefitsHint}>
              Mẫu gói chưa khai báo mô tả chi tiết từ máy chủ.
            </p>
          )}
          <dl className={catalog.drawerMetaGrid}>
            <div>
              <dt>Hạng cabin áp dụng</dt>
              <dd>{cabinLabel}</dd>
            </div>
            <div>
              <dt>Tàu nguồn mẫu gói</dt>
              <dd>{product.template.sourceShipName ?? 'Theo tàu của chuyến'}</dd>
            </div>
            <div>
              <dt>Thời gian mở bán dự kiến</dt>
              <dd>
                {journeyTime(product.offer.salesStart)} – {journeyTime(product.offer.salesEnd)}
              </dd>
            </div>
            <div>
              <dt>Cabin vật lý đã gắn</dt>
              <dd>
                {product.cabinMapping.cabinIds.length > 0
                  ? `${product.cabinMapping.cabinIds.length} cabin`
                  : 'Chưa gắn danh sách cabin vật lý'}
              </dd>
            </div>
          </dl>
        </section>

        {/* 2. Three Independent Status Dimensions */}
        <section className={catalog.drawerSection} aria-label="Tình trạng gói theo 3 chiều độc lập">
          <h3 className={catalog.drawerSectionTitle}>Tình trạng thương mại &amp; lựa chọn</h3>
          <dl className={catalog.drawerMetaGrid}>
            <div>
              <dt>Vòng đời thương mại</dt>
              <dd>
                <Badge label={dimensions.lifecycle.label} tone={dimensions.lifecycle.tone} />
              </dd>
            </div>
            <div>
              <dt>Trạng thái giá bán</dt>
              <dd>
                <Badge label={dimensions.pricing.label} tone={dimensions.pricing.tone} />
              </dd>
            </div>
            <div>
              <dt>Trạng thái trong chuyến</dt>
              <dd>
                <Badge label={dimensions.selection.label} tone={dimensions.selection.tone} />
              </dd>
            </div>
          </dl>
          {dimensions.blockers.length > 0 && (
            <Notice tone="warning" title="Nội dung cần hoàn thiện trước khi thêm vào chuyến">
              <ul style={{ margin: 0, paddingInlineStart: '18px' }}>
                {dimensions.blockers.map(reason => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </Notice>
          )}
        </section>

        {/* 3. Commercial Value & Fare Versions */}
        <section className={catalog.drawerSection} aria-label="Giá bán và phiên bản giá">
          <h3 className={catalog.drawerSectionTitle}>Giá bán mỗi hành khách &amp; phiên bản giá</h3>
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
                <>
                  <span>Phiên bản giá #{dimensions.activePrice.revisionNumber}</span>
                  <span>Trạng thái: {lifecycle[dimensions.activePrice.status] ?? dimensions.activePrice.status}</span>
                </>
              ) : (
                <span>Chưa có phiên bản giá áp dụng</span>
              )}
            </div>
          </div>
          {sortedPrices.length > 0 ? (
            <ul className={catalog.benefitDetailList}>
              {sortedPrices.map(price => (
                <li key={price.id} className={catalog.benefitDetailItem}>
                  <strong>
                    Phiên bản giá #{price.revisionNumber} · {formatPackagePrice(price)} / khách
                  </strong>
                  <span>
                    Trạng thái: {lifecycle[price.status] ?? price.status}
                    {price.id === candidate.eligiblePriceRevisionId ? ' · Phiên bản áp dụng cho hồ sơ' : ''}
                    {price.reviewReason ? ` · Ghi chú xét duyệt: ${price.reviewReason}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={catalog.emptyBenefitsHint}>
              Chưa có phiên bản giá nào được tạo cho gói này. Quản lý dịch vụ và hoạt động cần lập bảng giá để Quản lý vận hành phê duyệt.
            </p>
          )}
        </section>

        {/* 4. Guest Value — Grouped Benefits */}
        <section className={catalog.drawerSection} aria-label="Quyền lợi hành khách nhận được">
          <h3 className={catalog.drawerSectionTitle}>
            Hành khách sẽ nhận được gì từ gói này? ({product.template.benefits.length} quyền lợi)
          </h3>
          {benefitGroups.length === 0 ? (
            <p className={catalog.emptyBenefitsHint}>
              Phiên bản gói này chưa khai báo danh sách quyền lợi từ máy chủ.
            </p>
          ) : (
            benefitGroups.map(group => (
              <div key={group.inclusion} className={catalog.benefitGroupCard}>
                <div className={catalog.benefitGroupHeader}>
                  <strong>{group.title}</strong>
                  <Badge label={`${group.items.length} mục`} tone={group.tone} />
                </div>
                <ul className={catalog.benefitDetailList}>
                  {group.items.map(item => (
                    <li key={item.id} className={catalog.benefitDetailItem}>
                      <strong>{item.resourceName}</strong>
                      <span>
                        {item.resourceKindLabel}
                        {item.quantityLabel ? ` · Giới hạn: ${item.quantityLabel}` : ''}
                        {item.unlimited ? ' · Sử dụng không giới hạn' : ''}
                      </span>
                      {item.boundOccurrenceName && (
                        <span>Lịch áp dụng trên chuyến: {item.boundOccurrenceName}</span>
                      )}
                      {typeof item.requiresReservation === 'boolean' && (
                        <span>
                          {item.requiresReservation
                            ? 'Yêu cầu đăng ký trước khi sử dụng'
                            : 'Không yêu cầu đăng ký trước'}
                        </span>
                      )}
                      {item.eligibility && <span>Điều kiện áp dụng: {item.eligibility}</span>}
                      {(item.usageStartsAt || item.usageEndsAt) && (
                        <span>
                          Thời gian áp dụng:{' '}
                          {item.usageStartsAt ? journeyTime(item.usageStartsAt) : '—'} –{' '}
                          {item.usageEndsAt ? journeyTime(item.usageEndsAt) : '—'}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </section>
      </div>
    </Modal>
  )
}
