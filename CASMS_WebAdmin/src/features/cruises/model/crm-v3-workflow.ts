export const crmV3Stages = [
  ['PENDING_ASM', 'ASM chuẩn bị chương trình', 'Chờ Quản lý hoạt động và dịch vụ chuẩn bị'],
  ['PENDING_FINANCE', 'Finance xác nhận bảo hiểm', 'Chờ Tài chính xác nhận bảo hiểm'],
  ['PENDING_SHIP_REVIEW', 'Quản lý tàu kiểm tra phương án tàu', 'Chờ Quản lý tàu kiểm tra phương án'],
  ['SHIP_REVIEWED', 'CRM hoàn thiện hồ sơ', 'Đã rà soát phương án tàu · Chờ hoàn thiện hồ sơ'],
  ['PLANNER_CONFIRMED', 'OPS xét duyệt', 'Đã trình hồ sơ · Chờ Quản lý vận hành xét duyệt'],
] as const

export function crmV3StatusLabel(status: string) {
  return crmV3Stages.find(([value]) => value === status)?.[2] ?? ({
    OPS_APPROVED: 'Hồ sơ chuyến đã được phê duyệt',
    RETURNED: 'Yêu cầu chuẩn bị đã được trả lại',
    CANCELLED: 'Yêu cầu chuẩn bị đã bị hủy',
  } as Record<string, string>)[status] ?? 'Chưa xác minh trạng thái chuẩn bị'
}
