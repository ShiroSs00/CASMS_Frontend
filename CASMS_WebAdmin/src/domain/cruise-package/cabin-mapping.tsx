import { useSessionAccess } from '@/shared/auth'
import { ButtonLink, Notice, Panel, RecordFacts } from '@/shared/ui'

/**
 * SPEC_108 (R032-R037): Manual Ship Manager cabin confirmation has been removed.
 * Eligible cabins are derived automatically by the backend from (shipId, cabinType)
 * and share the real physical cabin inventory pool across offers of the same cabin type.
 */
export function CruisePackageCabinMapping() {
  return (
    <Panel title="Cabin theo gói du thuyền">
      <Notice tone="info" title="Đối chiếu cabin tự động theo tàu và hạng phòng">
        Hệ thống tự động xác định cabin phù hợp từ tàu và hạng cabin của phiên bản gói; không còn bước Quản lý tàu xác nhận cabin thủ công.
      </Notice>
    </Panel>
  )
}

export function CruisePackageMappingEvidence({
  shipName,
  mapping,
}: {
  shipName?: string | null
  mapping: {
    mappingId: string | null
    cabinIds: string[]
    confirmedAt: string | null
    blockers: { code: string; message: string }[]
  }
}) {
  const access = useSessionAccess()
  const firstBlocker = mapping.blockers[0]
  const isLegacyManualConfirmation = firstBlocker?.code === 'CABIN_MAPPING_CONFIRMATION_REQUIRED' || firstBlocker?.code === 'CABIN_MAPPING_STALE'
  const poolStatus =
    isLegacyManualConfirmation
      ? 'Tự động đối chiếu theo tàu & hạng cabin (máy chủ đang chạy chưa đồng bộ chế độ tự động nên vẫn trả yêu cầu xác nhận mapping cũ)'
      : firstBlocker
        ? firstBlocker.message
        : mapping.cabinIds.length > 0
          ? `Tự động đối chiếu · ${mapping.cabinIds.length} cabin khả dụng dùng chung theo hạng`
          : 'Chưa có cabin khả dụng thuộc hạng này trên tàu'

  return (
    <section aria-label="Tồn kho cabin theo hạng gói">
      <RecordFacts
        entries={[
          ['Tàu', shipName ?? 'Chưa đọc được tên tàu'],
          ['Cabin phù hợp', poolStatus],
        ]}
      />
      {access.has('CABIN_READ') && mapping.cabinIds.length > 0 && (
        <details>
          <summary>Xem danh sách cabin phù hợp ({mapping.cabinIds.length})</summary>
          <ul>
            {mapping.cabinIds.map((id, index) => (
              <li key={id}>
                <ButtonLink tone="secondary" to={`/ship-management/cabins/${encodeURIComponent(id)}`}>
                  Xem cabin {index + 1}
                </ButtonLink>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
