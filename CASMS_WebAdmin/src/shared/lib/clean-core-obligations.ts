/**
 * Shared canonical obligation, settlement type & settlement readiness formatters.
 * Lives in src/shared/lib so both Dashboard and Finance features stay boundary-clean.
 * Zero React/DOM imports for direct Node testability.
 */

export type ObligationBadgeTone = 'neutral' | 'success' | 'warning' | 'info' | 'error'

export function formatCostTypeVi(type: string): string {
  switch (type.trim().toUpperCase()) {
    case 'SHIP_CREW_RENTAL':
      return 'Thuê đội thuyền viên'
    case 'HOUSEKEEPING_RENTAL':
      return 'Thuê đội buồng phòng'
    case 'FUEL':
      return 'Nhiên liệu vận hành'
    case 'SHIP_PORT_FEE':
    case 'PORT_FEE':
      return 'Phí cảng & neo đậu'
    default:
      return 'Chi phí vận hành khác'
  }
}

/**
 * Translates all BE ReportingSettlementService.evaluateSettlementReadinessInternal blocking issue codes.
 */
export function formatReadinessIssueVi(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return 'Còn điều kiện bắt buộc trước khi lập phiếu quyết toán.'
  const upper = trimmed.toUpperCase()
  const colonIdx = upper.indexOf(':')
  const prefix = colonIdx >= 0 ? upper.slice(0, colonIdx) : upper
  const suffix = colonIdx >= 0 ? trimmed.slice(colonIdx + 1).trim() : ''

  switch (prefix) {
    case 'CRUISE_NOT_COMPLETED':
      return 'Chuyến du thuyền chưa ở trạng thái Hoàn thành vận hành.'
    case 'MISSING_SYNC_STATE':
      return 'Chưa khởi tạo trạng thái đồng bộ dữ liệu ngoại tuyến của chuyến.'
    case 'ZERO_SOURCES_NOT_CONFIRMED':
      return 'Quản lý vận hành chưa xác nhận chuyến không phát sinh nguồn đồng bộ ngoại tuyến.'
    case 'VOYAGE_SYNC_NOT_CLOSED':
    case 'SYNC_NOT_CLOSED':
      return 'Chuyến chưa chốt đồng bộ dữ liệu ngoại tuyến (cần chốt đồng bộ tại hồ sơ chuyến trước khi quyết toán).'
    case 'OPEN_OFFLINE_REVIEWS': {
      const count = /^\d+$/.test(suffix) ? Number(suffix) : null
      return count && count > 0
        ? `Còn ${count} bản ghi ngoại tuyến đang chờ rà soát.`
        : 'Còn bản ghi ngoại tuyến chưa được rà soát.'
    }
    case 'OPEN_PAYMENT_RECONCILIATIONS':
    case 'REFUND_PENDING': {
      const count = /^\d+$/.test(suffix) ? Number(suffix) : null
      return count && count > 0
        ? `Còn ${count} hồ sơ đối soát thanh toán đang mở liên quan đến chuyến này.`
        : 'Còn hồ sơ đối soát hoặc hoàn tiền liên quan đến chuyến chưa xử lý xong.'
    }
    case 'UNVERIFIED_COSTS':
    case 'UNVERIFIED_ACTUAL_COSTS': {
      const count = /^\d+$/.test(suffix) ? Number(suffix) : null
      if (count !== null && count > 0) {
        return `Còn ${count} khoản chi phí thực tế chưa được Tài chính xác minh.`
      }
      return 'Chưa có đủ khoản chi phí thực tế được Tài chính xác minh.'
    }
    case 'MISSING_MANDATORY_COST':
      return suffix
        ? `Thiếu khoản chi phí thực tế bắt buộc đã xác minh: ${formatCostTypeVi(suffix)}.`
        : 'Thiếu khoản chi phí thực tế bắt buộc đã xác minh.'
    default:
      if (/^[A-Z0-9_]+(?::[A-Z0-9_.-]+)?$/.test(trimmed)) {
        return 'Còn điều kiện bắt buộc trước khi lập phiếu quyết toán.'
      }
      return trimmed
  }
}

/**
 * BE PR #160 (BE-01): Canonical Vietnamese labels for SupplierObligationGrain.obligationStatus.
 * Strictly separates debt/settlement statuses from cruise lifecycle statuses.
 */
export function formatObligationStatusLabel(status: string | null | undefined): string {
  switch ((status ?? '').trim().toUpperCase()) {
    case 'PLANNED_COMMITMENT':
      return 'Cam kết chuyến sắp chạy'
    case 'IN_PROGRESS_COMMITMENT':
      return 'Đang thực hiện chuyến'
    case 'AWAITING_SYNC':
      return 'Chờ đồng bộ kết thúc chuyến'
    case 'REVIEW_BLOCKED':
      return 'Chờ đối soát / xác minh chi phí'
    case 'ELIGIBLE_UNSETTLED':
      return 'Đủ điều kiện lập phiếu quyết toán'
    case 'SETTLEMENT_DRAFT':
      return 'Phiếu nháp (chưa chốt)'
    case 'SETTLEMENT_READY_FOR_REVIEW':
      return 'Phiếu chờ duyệt chốt'
    case 'FINALIZED_UNPAID':
      return 'Đã chốt — Chưa thanh toán'
    case 'FINALIZED_PARTIALLY_PAID':
      return 'Đã chốt — Thanh toán một phần'
    case 'FINALIZED_PAID':
      return 'Đã thanh toán đủ'
    case 'ZERO_OBLIGATION':
      return 'Không phát sinh công nợ (0\u00A0₫)'
    case 'NO_OBLIGATION':
      return 'Chưa phát sinh công nợ'
    case 'CANCELLED_NO_NEW_OBLIGATION':
      return 'Chuyến đã hủy — không phát sinh'
    default:
      return 'Đang đối soát công nợ'
  }
}

export function obligationStatusTone(status: string | null | undefined): ObligationBadgeTone {
  switch ((status ?? '').trim().toUpperCase()) {
    case 'FINALIZED_PAID':
      return 'success'
    case 'FINALIZED_UNPAID':
    case 'FINALIZED_PARTIALLY_PAID':
      return 'warning'
    case 'PLANNED_COMMITMENT':
    case 'IN_PROGRESS_COMMITMENT':
    case 'AWAITING_SYNC':
    case 'REVIEW_BLOCKED':
    case 'ELIGIBLE_UNSETTLED':
    case 'SETTLEMENT_DRAFT':
    case 'SETTLEMENT_READY_FOR_REVIEW':
      return 'info'
    case 'ZERO_OBLIGATION':
    case 'NO_OBLIGATION':
    case 'CANCELLED_NO_NEW_OBLIGATION':
    default:
      return 'neutral'
  }
}

export function formatSettlementTypeLabel(type: string | null | undefined): string {
  switch ((type ?? '').trim().toUpperCase()) {
    case 'CREW_RENTAL':
      return 'Thuê đội nhân sự'
    case 'COMMERCIAL':
    case 'SERVICE_COMMISSION':
      return 'Dịch vụ thương mại'
    default:
      return 'Công nợ đối tác'
  }
}

/**
 * Computes accurate top-level debt status badge for Supplier Dashboard hero card.
 * Never labels zero-activity suppliers as "Đã tất toán" (fixes UI-06 #3).
 */
export function formatSupplierDebtHeroBadge(summary: {
  readonly hasCanonicalObligations: boolean
  readonly totalPayableVnd: number
  readonly settledPaidVnd: number
  readonly outstandingPayableVnd: number
  readonly finalizedApprovedVnd: number
  readonly outstandingFinalizedVnd: number
  readonly pendingSettlementVnd: number
  readonly plannedCommittedVnd: number
  readonly inProgressVnd: number
}): { label: string; tone: ObligationBadgeTone } {
  if (summary.hasCanonicalObligations) {
    if (summary.outstandingFinalizedVnd > 0) {
      return { label: 'Chờ thanh toán', tone: 'warning' }
    }
    if (summary.pendingSettlementVnd > 0) {
      return { label: 'Chờ quyết toán', tone: 'info' }
    }
    if (summary.plannedCommittedVnd + summary.inProgressVnd > 0) {
      return { label: 'Đang phát sinh dự kiến', tone: 'info' }
    }
    if (summary.finalizedApprovedVnd > 0 && summary.settledPaidVnd >= summary.finalizedApprovedVnd) {
      return { label: 'Đã tất toán', tone: 'success' }
    }
    if (summary.totalPayableVnd === 0 && summary.finalizedApprovedVnd === 0 && summary.settledPaidVnd === 0) {
      return { label: 'Chưa phát sinh công nợ', tone: 'neutral' }
    }
    return { label: 'Không phát sinh công nợ', tone: 'neutral' }
  }
  if (summary.totalPayableVnd === 0 && summary.settledPaidVnd === 0 && summary.outstandingPayableVnd === 0) {
    return { label: 'Chưa phát sinh công nợ', tone: 'neutral' }
  }
  return summary.outstandingPayableVnd > 0
    ? { label: 'Chờ thanh toán', tone: 'warning' }
    : { label: 'Đã tất toán', tone: 'success' }
}

export type SettlementDueDateStatus =
  | 'UNKNOWN'
  | 'NOT_APPLICABLE'
  | 'NOT_DUE'
  | 'DUE_TODAY'
  | 'OVERDUE'

export function normalizeDueDateStatus(raw: string | null | undefined): SettlementDueDateStatus | null {
  switch ((raw ?? '').trim().toUpperCase()) {
    case 'UNKNOWN':
      return 'UNKNOWN'
    case 'NOT_APPLICABLE':
      return 'NOT_APPLICABLE'
    case 'NOT_DUE':
      return 'NOT_DUE'
    case 'DUE_TODAY':
      return 'DUE_TODAY'
    case 'OVERDUE':
      return 'OVERDUE'
    default:
      return null
  }
}

export function formatIsoDateVn(isoDate: string | null | undefined): string {
  if (!isoDate) return '—'
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim())
  if (!m) return isoDate
  return `${m[3]}/${m[2]}/${m[1]}`
}

/**
 * BE PR #162 (V52 / BE-SETTLE-01): Honest Vietnamese presentation of settlement dueDateStatus.
 * NEVER renders UNKNOWN (legacy due_date IS NULL) as on-time.
 */
export function formatDueDateStatusVi(params: {
  readonly dueDate?: string | null
  readonly dueDateStatus?: string | null
  readonly isOverdue?: boolean | null
  readonly overdueDays?: number | null
}): { readonly label: string; readonly tone: ObligationBadgeTone } | null {
  const status = normalizeDueDateStatus(params.dueDateStatus)
  if (!status || status === 'NOT_APPLICABLE') return null
  if (status === 'OVERDUE') {
    const days = typeof params.overdueDays === 'number' && Number.isSafeInteger(params.overdueDays) && params.overdueDays > 0
      ? params.overdueDays
      : null
    return {
      label: days ? `Quá hạn ${days} ngày` : 'Quá hạn thanh toán',
      tone: 'error',
    }
  }
  if (status === 'DUE_TODAY') {
    return { label: 'Đến hạn hôm nay', tone: 'warning' }
  }
  if (status === 'NOT_DUE') {
    return {
      label: params.dueDate ? `Hạn ${formatIsoDateVn(params.dueDate)}` : 'Chưa đến hạn',
      tone: 'info',
    }
  }
  return { label: 'Chưa có hạn thanh toán', tone: 'neutral' }
}
