import {planMakerReason} from './operations-workflow'
import type { useSessionAccess } from '@/shared/auth'
import type { MainflowAction, PlanView } from '../api/mainflow-api'

export const planReviewStates = {
  DRAFT: { title: 'Đang soạn', description: 'Hoàn thiện các thông tin còn thiếu, sau đó gửi hồ sơ chuyến khởi hành cho Quản lý vận hành.', tone: 'neutral' },
  WITHDRAWN: { title: 'Đã rút hồ sơ', description: 'Kiểm tra các thay đổi và gửi lại hồ sơ chuyến khởi hành cho Quản lý vận hành khi hoàn tất.', tone: 'neutral' },
  SUBMITTED: { title: 'Chờ xét duyệt', description: 'Kế hoạch đã được gửi đến Quản lý vận hành. Theo dõi kết quả xét duyệt tại đây.', tone: 'info' },
  APPROVED: { title: 'Đã phê duyệt', description: 'Kế hoạch đã được duyệt. Quản lý vận hành tiếp tục xác nhận sẵn sàng mở bán, sau đó chọn các gói để mở bán.', tone: 'success' },
  REJECTED: { title: 'Đã từ chối', description: 'Xem lý do phản hồi từ Quản lý vận hành bên dưới để xử lý bước tiếp theo.', tone: 'error' },
  REVISION_REQUESTED: { title: 'Cần chỉnh sửa', description: 'Cập nhật kế hoạch theo phản hồi bên dưới, sau đó gửi lại cho Quản lý vận hành xét duyệt.', tone: 'warning' },
} as const

export function planReviewActions(data: PlanView, access: ReturnType<typeof useSessionAccess>): MainflowAction[] {
  const crm=access.roles.includes('CRUISE_MANAGER')&&access.canDo('CRUISE_UPDATE_DRAFT')
  const ops=access.roles.includes('OPERATIONS_MANAGER')&&access.canDo('ITINERARY_APPROVE')
  return (['submit','withdraw','approve','reject','request-revision','ready'] as const).filter(action=>
    data.allowedActions.includes(action==='ready'?'SET_READY':action.toUpperCase().replace('-','_'))
    && (action==='ready'?access.roles.includes('OPERATIONS_MANAGER')&&access.canDo('CRUISE_VALIDATE')&&data.readyBlockers.length===0:action==='submit'||action==='withdraw'?crm:ops)
    && (action!=='submit'||access.has('CRUISE_PREPARATION_READ')&&access.has('CRUISE_PREPARATION_SUBMIT'))
    && (!['approve','reject','request-revision'].includes(action)||Boolean(access.userId)&&data.submittedBy!==access.userId)
    && (action!=='approve'||!planMakerReason(data,access.userId)&&data.planBlockers.length===0))
}
