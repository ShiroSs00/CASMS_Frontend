import { useCallback } from 'react'
import { useReadQuery } from '@/shared/api'
import { cruiseApi } from '../api/cruise-api'
import { Notice, Button, ButtonLink, Loading, Panel, ReadinessIndicator, Tabs } from '@/shared/ui'
import { canRoleOpenAdminPath } from '@/shared/ui/admin-shell'
import { useSessionAccess } from '@/shared/auth'
import type { CruiseDetailView } from '../model/cruise-view'
import {
  operationsPreparationSections,
  allowedDepartureSections,
  preparationIssueSection,
  preparationProblems,
  type DepartureSection,
} from '../model/preparation'
import styles from './DeparturePreparation.module.css'
import { preparationApi, preparationStatusLabels } from '../api/preparation-api'
import { businessCopy } from '@/shared/i18n/business-copy'

const preparationGroups: readonly { code: string; title: string; destination: DepartureSection }[] = [
  { code: 'TECHNICAL_NAUTICAL', title: 'Kỹ thuật tàu và hàng hải', destination: 'resources' },
  { code: 'HOTEL_CABIN', title: 'Cabin', destination: 'preparation' },
  { code: 'ENTERTAINMENT_SHORE', title: 'Hoạt động và tham quan trên bờ', destination: 'program' },
  { code: 'SAFETY_CREW', title: 'Nhân sự phục vụ trên tàu', destination: 'preparation' },
]

export function DepartureTabs({
  section,
  onChange,
  operationsStage,
  excludeKeys,
}: {
  section: DepartureSection
  onChange: (section: DepartureSection) => void
  operationsStage?: 1 | 3
  excludeKeys?: readonly DepartureSection[]
}) {
  const access = useSessionAccess()
  const tabs = allowedDepartureSections(access)
    .filter(
      ([key]) =>
        !excludeKeys?.includes(key) &&
        (!operationsStage ||
          (key !== 'changes' &&
            (operationsStage === 3
              ? operationsPreparationSections.includes(key)
              : !operationsPreparationSections.includes(key)))),
    )
    .sort((a, b) =>
      operationsStage === 3
        ? operationsPreparationSections.indexOf(a[0]) - operationsPreparationSections.indexOf(b[0])
        : 0,
    )
  return <Tabs id="departure" label="Nội dung chuyến khởi hành" value={section}
    items={tabs.map(([key, label]) => ({ key, label }))} onChange={onChange} />
}

export function PreparationOverview({
  detail,
  loading,
  onSection,
}: {
  detail: CruiseDetailView
  loading: boolean
  onSection: (section: DepartureSection) => void
}) {
  const access = useSessionAccess()
  const problems = preparationProblems(detail)
  const sections = allowedDepartureSections(access)
  const showChecks = sections.some(([key]) => key === 'checks')
  const canRead = access.has('CRUISE_PREPARATION_READ')
  const cruiseId = detail.cruise.cruiseId
  const preparation = useReadQuery(
    `preparation-overview:${access.userId}:${cruiseId}:${detail.cruise.revision}:${canRead}`,
    useCallback(signal => (canRead ? preparationApi.get(cruiseId, signal) : Promise.resolve(null)), [canRead, cruiseId]),
  )
  return (
    <div className={styles.summary}>
      <div className={styles.statusLine}>
        <div>
          <strong>
            {!showChecks || !access.canDo('CRUISE_VALIDATE')
              ? 'Thông tin chuyến khởi hành'
              : loading
                ? 'Đang cập nhật điều kiện'
                : detail.readiness.stale
                  ? 'Dữ liệu đã đổi, cần kiểm tra lại'
                  : detail.readiness.state === 'READY'
                    ? 'Đạt kiểm tra sẵn sàng vận hành'
                    : detail.readiness.state === 'BLOCKED'
                      ? 'Còn điều kiện cần xử lý'
                      : 'Chưa xác định điều kiện vận hành'}
          </strong>
          <p>{detail.departurePort.portName + ' → ' + detail.returnPort.portName}</p>
        </div>
        {showChecks && access.canDo('CRUISE_VALIDATE') && (
          <Button tone="secondary" onClick={() => onSection('checks')}>
            Xem điều kiện
          </Button>
        )}
      </div>
      <Panel title="Chuẩn bị chuyến khởi hành">
        {showChecks && (
          <div className={styles.workspaceIntro}>
            <div>
              <strong>Tình trạng kiểm tra vận hành</strong>
              <p>Kết quả kiểm tra không thay thế xác nhận của từng bộ phận hoặc quyết định mở bán.</p>
            </div>
            {loading ? (
              <Loading label="Đang cập nhật…" />
            ) : (
              <ReadinessIndicator state={detail.readiness.stale ? 'UNKNOWN' : detail.readiness.state} />
            )}
          </div>
        )}
        <p className={styles.workspaceNote}>{businessCopy('preparation.dashboard.responsibility')}</p>
        {preparation.loading && <Loading />}
        {preparation.error && (
          <Notice title="Chưa tải được hồ sơ chuẩn bị">
            <Button onClick={preparation.retry}>Thử lại</Button>
          </Notice>
        )}
        <div className={styles.preparationGroups} aria-label="Các nhóm chuẩn bị">
          {preparationGroups.map(group => {
            const progress = preparation.data?.sections.find(section => section.sectionCode === group.code)
            return (
              <section key={group.code} className={styles.preparationGroup}>
                <div>
                  <h3>{group.title}</h3>
                  <p>{progress ? preparationStatusLabels[progress.status] : preparation.loading ? 'Đang tải…' : 'Chưa có thông tin'}</p>
                  {progress?.returnReason && <p>Phản hồi của Vận hành: {progress.returnReason}</p>}
                </div>
                {sections.some(([key]) => key === group.destination) && (
                  <Button tone="secondary" onClick={() => onSection(group.destination)}>Mở công việc</Button>
                )}
              </section>
            )
          })}
        </div>
        <div className={styles.workLinks}>
          {sections
            .filter(([key]) => key !== 'overview')
            .map(([key, label]) => (
              <button key={key} type="button" onClick={() => onSection(key)}>
                <span>{label}</span>
                <span aria-hidden="true">→</span>
              </button>
            ))}
        </div>
      </Panel>
      {showChecks && access.canDo('CRUISE_VALIDATE') && (
        <Panel title="Việc cần xử lý">
          {loading ? (
            <Loading label="Đang đọc kết quả kiểm tra…" />
          ) : problems.length ? (
            <ul className={styles.problems}>
              {problems.slice(0, 3).map(check => (
                <li key={check.key} className={styles.problem}>
                  <div>
                    <strong>{check.label}</strong>
                    <p>{check.reason}</p>
                  </div>
                  <Button
                    tone="text"
                    onClick={() =>
                      onSection(
                        allowedDepartureSections(access).some(([key]) => key === preparationIssueSection(check))
                          ? preparationIssueSection(check)
                          : 'checks',
                      )
                    }
                  >
                    Đi xử lý
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p>
              {detail.readiness.state === 'READY'
                ? 'Không có vấn đề trong bộ kiểm tra vận hành hiện có.'
                : 'Chưa có đủ kết quả để xác định các điều kiện còn thiếu.'}
            </p>
          )}
          {problems.length > 3 && (
            <Button tone="text" onClick={() => onSection('checks')}>
              Xem toàn bộ điều kiện
            </Button>
          )}
        </Panel>
      )}
    </div>
  )
}

export function ProgramDestinations({ detail }: { detail: CruiseDetailView }) {
  const access = useSessionAccess()
  const canOpen = (path: string) => canRoleOpenAdminPath(access.roles, path, '', access)
  return (
    <Panel title="Danh mục và công việc liên quan">
      <div className={styles.links}>
        {access.has('ACTIVITY_READ') && canOpen('/asm/catalog/activities') && (
          <div className={styles.linkRow}>
            <div>
              <strong>Hoạt động trên tàu</strong>
              <p>Cấu hình hoạt động của chuyến khởi hành đang xem.</p>
            </div>
            <ButtonLink
              tone="secondary"
              to={
                access.canDo('ACTIVITY_CREATE') && canOpen('/asm/catalog/activities/new')
                  ? '/asm/catalog/activities/new?' +
                    new URLSearchParams({
                      cruiseId: detail.cruise.cruiseId,
                      returnTo: '/cruise-management/cruises/' + detail.cruise.cruiseId + '?section=program',
                    })
                  : '/asm/catalog/activities?' + new URLSearchParams({ cruiseId: detail.cruise.cruiseId })
              }
            >
              {access.canDo('ACTIVITY_CREATE') ? 'Tạo hoạt động cho chuyến' : 'Mở hoạt động'}
            </ButtonLink>
          </div>
        )}
        {access.has('EXCURSION_READ') && (
          <div className={styles.linkRow}>
            <div>
              <strong>Tour tham quan trên bờ</strong>
              <p>
                Đối chiếu đúng lần ghé và giờ địa phương của cảng; cùng một cảng có thể được ghé nhiều lần.
              </p>
            </div>
            {allowedDepartureSections(access).some(([key]) => key === 'schedule') ? (
              <ButtonLink
                tone="secondary"
                to={'/cruise-management/cruises/' + encodeURIComponent(detail.cruise.cruiseId) + '?section=schedule'}
              >
                Xem lịch và lần ghé
              </ButtonLink>
            ) : (
              <span>Chưa có quyền xem lịch chuyến khởi hành</span>
            )}
          </div>
        )}
        {access.has('SERVICE_READ') && canOpen('/asm/catalog/services') && (
          <div className={styles.linkRow}>
            <div>
              <strong>Dịch vụ và khung phục vụ</strong>
              <p>
                Cần đối chiếu kế hoạch phục vụ và bằng chứng với bộ phận phụ trách. Khung phục vụ không mặc nhiên tạo suất đặt hoặc xác nhận hoàn tất.
              </p>
            </div>
            <ButtonLink tone="secondary" to="/asm/catalog/services">
              Mở dịch vụ
            </ButtonLink>
          </div>
        )}
      </div>
    </Panel>
  )
}

export function DepartureSalesBoundary({ cruiseId }: { cruiseId: string }) {
  const access = useSessionAccess()
  const packages = useReadQuery(
    'departure-packages:' + cruiseId,
    useCallback(signal => cruiseApi.listPackages(cruiseId, signal), [cruiseId]),
  )
  return (
    <Panel title="Cấu hình bán">
      {packages.loading ? (
        <Loading label="Đang tải gói dịch vụ của chuyến khởi hành…" />
      ) : packages.error ? (
        <Notice title="Chưa tải được gói dịch vụ" tone="error">
          {packages.error.message}
          <Button tone="secondary" onClick={packages.retry}>
            Thử lại
          </Button>
        </Notice>
      ) : packages.data?.length ? (
        <ul className={styles.problems}>
          {packages.data.map(item => (
            <li key={item.cruiseTourPackageId} className={styles.problem}>
              <div>
                <strong>{item.packageName}</strong>
                <p>
                  {item.packageCode} · {item.active ? 'Đang gắn với chuyến khởi hành' : 'Đã ngừng áp dụng'}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p>Chưa có gói dịch vụ gắn với chuyến khởi hành.</p>
      )}
      <div className={styles.scope}>
        <p>
          Chưa thể xác nhận phạm vi nhận đặt chỗ. Cần hoàn tất kiểm tra giá, quy định và sản phẩm được phép bán trước khi mở hoặc mở lại bán.
        </p>
        <p>Phát hành chuyến khởi hành và kết quả sẵn sàng vận hành không thay thế điều kiện mở bán.</p>
      </div>
      {access.has('BOOKING_READ') && canRoleOpenAdminPath(access.roles, '/booking-agent/bookings', '', access) && (
        <div className={styles.linkRow}>
          <div>
            <strong>Đặt chỗ hiện có</strong>
            <p>Tra cứu theo chuyến khởi hành trong chức năng đặt chỗ.</p>
          </div>
          <ButtonLink tone="secondary" to="/booking-agent/bookings">
            Mở danh sách đặt chỗ
          </ButtonLink>
        </div>
      )}
    </Panel>
  )
}
