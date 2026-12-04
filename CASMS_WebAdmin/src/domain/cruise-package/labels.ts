import type {ResourceType, Inclusion} from './api'

export const lifecycle: Record<string,string> = { DRAFT:'Đang soạn', READY:'Đã lập giá', PUBLISHED:'Đã phát hành', SUPERSEDED:'Đã có phiên bản mới', SUBMITTED:'Đang chờ duyệt', APPROVED:'Đã duyệt', RETURNED:'Đã trả lại' }
export const resourceLabels: Record<ResourceType,string> = { ACTIVITY:'Hoạt động trên tàu', EXCURSION:'Tour bờ', SERVICE:'Dịch vụ' }
export const inclusionLabels: Record<Inclusion,string> = { INCLUDED:'Đã bao gồm', LIMITED_INCLUDED:'Bao gồm có giới hạn', OPTIONAL:'Tùy chọn mua thêm', NOT_INCLUDED:'Không bao gồm' }

export const offerConditionCopy: Record<string,string> = {
  OFFER_NOT_PUBLISHED:'Gói chưa được phát hành.',
  TEMPLATE_NOT_PUBLISHED:'Cần dùng phiên bản mẫu đã phát hành.',
  SHIP_CHANGED:'Cần kiểm tra lại gói sau khi đổi tàu.',
  PRICE_NOT_APPROVED:'Giá cần được Quản lý vận hành duyệt.',
  OUTSIDE_SALES_WINDOW:'Chưa ở trong thời gian bán của gói.',
  CABIN_MAPPING_INVENTORY_UNAVAILABLE:'Hạng phòng chưa có cabin khả dụng.',
  BENEFIT_OCCURRENCE_UNBOUND:'Cần chọn lần phục vụ cho quyền lợi còn thiếu.',
  SERVICE_NOT_AVAILABLE_ON_SHIP:'Cần bố trí dịch vụ đang hoạt động trên tàu.',
  BENEFIT_OCCURRENCE_WRONG_CRUISE:'Cần chọn lần phục vụ thuộc chuyến này.',
  INCLUDED_BENEFIT_UNAVAILABLE:'Kiểm tra trạng thái mở đăng ký, trạng thái dịch vụ và chỗ còn lại của quyền lợi đã gắn.',
}
