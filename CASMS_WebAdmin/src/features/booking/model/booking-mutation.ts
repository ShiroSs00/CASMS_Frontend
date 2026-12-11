import { ApiError } from '@/shared/api'

/** Customer copy is selected from reviewed codes; never render an arbitrary server message. */
export function bookingTransactionFailure(error:unknown) {
  if(error instanceof ApiError){
    const cabinErrors: Record<string, string> = {
      CABIN_ONLY_SELECTION_INVALID: 'Kiểm tra lại phòng và số khách trong từng phòng.',
      CABIN_ROOM_DUPLICATE: 'Mỗi phòng chỉ được chọn một lần.',
      CABIN_ROOM_UNAVAILABLE: 'Phòng vừa chọn không còn trống nguyên phòng. Chọn lại phòng, thông tin khách vẫn được giữ.',
      CABIN_ROOM_RATE_NOT_APPROVED: 'Hạng phòng chưa có giá được duyệt. Kiểm tra lại danh sách phòng.',
      CABIN_ROOM_RATE_STALE: 'Giá phòng đã thay đổi. Hãy kiểm tra giá và lấy báo giá mới.',
      CABIN_GROUP_MOVE_CLOSED: 'Chỉ đổi phòng trước khởi hành khi đặt chỗ còn hiệu lực.',
      CABIN_GROUP_MOVE_CONFIRMATION_REQUIRED: 'Cần xác nhận đổi phòng cho cả nhóm khách.',
      CABIN_GROUP_ALREADY_BOARDED: 'Không thể đổi phòng khi khách đã lên hoặc rời tàu.',
      CABIN_GROUP_ASSIGNMENT_INVALID: 'Chưa xác minh được nhóm khách cùng phòng. Tải lại đặt chỗ để kiểm tra.',
      CABIN_OVERCAPACITY: 'Số khách trong phòng vượt quá sức chứa cho phép.',
      PACKAGE_NOT_ALLOWED_IN_CABIN_ONLY_SCOPE: 'Phương án bán phòng độc lập không nhận gói kèm theo.',
      QUOTE_OWNERSHIP_MISMATCH: 'Báo giá không thuộc tài khoản đang dùng. Kiểm tra lại phiên đăng nhập.',
      BOOKING_CONTRACT_FORBIDDEN: 'Tài khoản không có quyền chấp nhận hợp đồng cho đặt chỗ này.',
      BOOKING_CONTRACT_REQUIRED: 'Đặt chỗ chưa có hồ sơ hợp đồng để xác nhận.',
      CONTRACT_CANCELLED: 'Hợp đồng đã bị hủy và không thể chấp nhận lại.',
      CONTRACT_ALREADY_ACCEPTED_CONFLICT: 'Hợp đồng đã được chấp nhận với chứng từ khác; không thể ghi đè.',
      DOCUMENT_REFERENCE_REQUIRED: 'Cần nhập mã hồ sơ bản ký hợp đồng.',
      PASSENGER_MISMATCH: 'Người ký hợp đồng phải là hành khách đang tham gia trong đặt chỗ này.',
      RECOVERY_NOT_FOUND: 'Chưa tìm thấy kết quả cho mã giao dịch này. Vui lòng đối chiếu trước khi tạo đặt chỗ khác.',
      FORBIDDEN_RECOVERY: 'Không có quyền xác thực cho giao dịch đặt chỗ này. Kiểm tra lại phiên đăng nhập.',
      RECOVERY_OWNERSHIP_REQUIRED: 'Cần xác thực chủ sở hữu giao dịch để phục hồi đặt chỗ.',
      RECOVERY_UNAVAILABLE: 'Dữ liệu phục hồi đặt chỗ chưa sẵn sàng để đối chiếu. Liên hệ bộ phận hỗ trợ trước khi tạo đặt chỗ khác.',
      IDEMPOTENCY_KEY_REQUIRED: 'Thiếu mã chống trùng giao dịch (Idempotency-Key). Vui lòng tải lại bước xác nhận.',
      IDEMPOTENCY_CONFLICT: 'Mã giao dịch đã được dùng cho yêu cầu khác hoặc đang xử lý song song. Kiểm tra kết quả trước khi thử lại.',
      BOOKING_CANCELLED: 'Đặt chỗ đã bị hủy nên không thể thực hiện thao tác này.',
      SERVICE_PACKAGE_NOT_AVAILABLE: 'Gói dịch vụ bổ sung không còn mở bán cho chuyến khởi hành này.',
      SERVICE_PACKAGE_QUOTA_EXHAUSTED: 'Gói dịch vụ bổ sung đã hết lượt bán. Vui lòng chọn gói khác hoặc bỏ chọn.',
      SERVICE_PACKAGE_REVISION_MISMATCH: 'Giá hoặc điều kiện gói dịch vụ vừa cập nhật. Danh mục đã được tải lại để bạn chọn lại.',
      PACKAGE_VOUCHER_INVALID: 'Mã ưu đãi gói dịch vụ không hợp lệ, đã hết hạn hoặc không áp dụng cho gói đã chọn.',
      PACKAGE_VOUCHER_EXPIRED: 'Mã ưu đãi gói dịch vụ đã hết hạn sử dụng.',
      PACKAGE_VOUCHER_NOT_APPLICABLE: 'Mã ưu đãi không áp dụng cho gói dịch vụ đã chọn.',
      INSURANCE_OPTIONAL_NOT_AVAILABLE: 'Gói bảo hiểm bổ sung đã chọn không còn hiệu lực cho chuyến khởi hành này.',
      INSURANCE_OPTIONAL_RETIRED: 'Gói bảo hiểm bổ sung đã ngừng mở bán. Vui lòng kiểm tra lại lựa chọn.',
    }
    if (error.code && Object.hasOwn(cabinErrors, error.code)) return cabinErrors[error.code]
    if(error.code==='FARE_CATEGORY_CAPACITY_UNAVAILABLE')return 'Hạng cabin này không còn đủ phòng phù hợp cho các nhóm đã chọn. Vui lòng chọn lại hạng phòng hoặc cách bố trí nhóm.'
    if(error.code==='PAYMENT_SCHEDULE_UNAVAILABLE')return 'Hình thức thanh toán đã chọn không phù hợp với các hạn thanh toán của chuyến. Chọn hình thức được hệ thống cho phép và yêu cầu báo giá mới; thông tin hành khách vẫn được giữ.'
    if(error.code==='BOOKING_CONTRACT_NOT_ACCEPTED')return 'Cần ghi nhận hợp đồng đã ký trước khi xác nhận đặt chỗ.'
    if(error.code==='BOOKING_CONTRACT_FORBIDDEN')return 'Tài khoản không có quyền chấp nhận hợp đồng cho đặt chỗ này.'
    if(error.code==='BOOKING_CONTRACT_REQUIRED')return 'Đặt chỗ chưa có hồ sơ hợp đồng để xác nhận.'
    if(error.code==='CONTRACT_CANCELLED')return 'Hợp đồng đã bị hủy và không thể chấp nhận lại.'
    if(error.code==='CONTRACT_ALREADY_ACCEPTED_CONFLICT')return 'Hợp đồng đã được chấp nhận với chứng từ khác; không thể ghi đè.'
    if(error.code==='DOCUMENT_REFERENCE_REQUIRED')return 'Cần nhập mã hồ sơ bản ký hợp đồng.'
    if(error.code==='PASSENGER_MISMATCH')return 'Người ký hợp đồng phải là hành khách đang tham gia trong đặt chỗ này.'
    if(error.code==='BOOKING_DEPOSIT_NOT_PAID')return 'Khoản thu đã được đối soát chưa đủ mức cọc yêu cầu. Kiểm tra thanh toán trước khi xác nhận đặt chỗ.'
    if(error.code==='CANCELLATION_CASE_REQUIRED')return 'Đặt chỗ này cần gửi yêu cầu hủy để bộ phận tài chính xem xét. Không hủy trực tiếp.'
    if(error.code==='FARE_CABIN_CHANGE_NOT_SUPPORTED')return 'Chưa hỗ trợ đổi cabin của gói du thuyền trong luồng này. Giữ nguyên nhóm và cabin đã phân.'
    if(error.code==='RECOVERY_IN_PROGRESS')return 'Yêu cầu đặt chỗ vẫn đang xử lý. Kiểm tra kết quả sau; không tạo lại đặt chỗ.'
    if(error.code==='RECOVERY_NOT_FOUND')return 'Chưa tìm thấy kết quả cho mã giao dịch này. Vui lòng đối chiếu trước khi tạo đặt chỗ khác.'
    if(['FORBIDDEN_RECOVERY','RECOVERY_OWNERSHIP_REQUIRED','QUOTE_OWNERSHIP_MISMATCH'].includes(error.code??''))return 'Không có quyền xác thực cho báo giá hoặc giao dịch đặt chỗ này. Kiểm tra lại phiên đăng nhập.'
    if(error.code==='RECOVERY_UNAVAILABLE')return 'Dữ liệu phục hồi đặt chỗ chưa sẵn sàng để đối chiếu. Liên hệ bộ phận hỗ trợ trước khi tạo đặt chỗ khác.'
    if(error.code==='IDEMPOTENCY_KEY_REQUIRED')return 'Thiếu mã chống trùng giao dịch (Idempotency-Key). Vui lòng tải lại bước xác nhận.'
    if(error.code==='IDEMPOTENCY_CONFLICT')return 'Mã giao dịch đã được dùng cho yêu cầu khác hoặc đang xử lý song song. Kiểm tra kết quả trước khi thử lại.'
    if(error.code==='BUSINESS_POLICY_REQUIRED')return 'Hiện chưa thể phát hành báo giá hoặc nhận đặt chỗ cho lựa chọn này. Vui lòng thử lại sau hoặc liên hệ bộ phận hỗ trợ.'
    if(['SALE_SUSPENDED','CRUISE_SALE_STOPPED'].includes(error.code??''))return 'Chuyến khởi hành đang tạm dừng nhận đặt chỗ mới. Thông tin bạn đã nhập vẫn được giữ.'
    if(['FARE_QUOTED_PRICE_STALE','QUOTE_INVALIDATED','QUOTE_POLICY_MISMATCH','QUOTE_SELECTION_MISMATCH','FARE_OFFER_INELIGIBLE','FARE_OFFER_NOT_AVAILABLE','PACKAGE_NOT_AVAILABLE_FOR_CRUISE','PACKAGE_NOT_ACTIVE'].includes(error.code??''))return 'Giá hoặc điều kiện của lựa chọn đã thay đổi. Kiểm tra lại hành trình và gói trước khi yêu cầu báo giá mới.'
    if(error.code==='PRIMARY_EMAIL_REQUIRED')return 'Cần nhập email của hành khách đại diện để tiếp nhận đặt chỗ và hướng dẫn hợp đồng.'
    if(error.code==='PASSENGER_ACCOUNT_REQUIRED')return 'Email liên hệ này không thể dùng để đặt chỗ hành khách. Vui lòng sử dụng email hành khách hợp lệ khác.'
    if(error.code==='BOOKING_EMAIL_REQUIRED')return 'Đặt chỗ cần có email liên hệ hợp lệ của hành khách đại diện.'
    if(error.code==='PASSENGER_IDENTITY_MISMATCH')return 'Thông tin định danh (họ tên, ngày sinh hoặc số giấy tờ) không khớp với hồ sơ hành khách đã lưu. Để trống ngày sinh/giấy tờ nếu dùng lại hồ sơ cũ, hoặc xác minh cập nhật hồ sơ trước khi tạo đặt chỗ.'
    if(error.code==='BOOKING_HOLD_EXPIRED')return 'Giữ chỗ không còn hiệu lực. Kiểm tra lại tình trạng đặt chỗ trước khi tiếp tục.'
    if(error.status===0||error.status>=500)return 'Chưa xác định được kết quả đặt chỗ. Vui lòng kiểm tra lại trước khi tạo đặt chỗ khác.'
    if(error.status===401||error.status===403)return 'Tài khoản hiện chưa được phép thực hiện thao tác này. Kiểm tra đăng nhập hoặc liên hệ bộ phận hỗ trợ.'
  }
  return 'Chưa thể hoàn tất yêu cầu. Kiểm tra lại thông tin và kết quả thao tác trước khi gửi tiếp.'
}

const AMBIGUOUS_COMMIT_CODES = new Set([
  'RECOVERY_IN_PROGRESS',
  'IDEMPOTENCY_CONFLICT',
  'RECOVERY_UNAVAILABLE',
  'QUOTE_ALREADY_COMMITTED',
])

export function bookingMutationFailure(error: unknown) {
  // Only explicit pre-write rejections establish that a write was not accepted.
  // Ambiguous idempotency/in-progress 409 conflicts, timeouts, or 5xx responses
  // may follow an accepted or in-flight commit and MUST preserve pending recovery.
  const ambiguousCommit = error instanceof ApiError && Boolean(error.code) && AMBIGUOUS_COMMIT_CODES.has(error.code!)
  const rejected = !ambiguousCommit && error instanceof ApiError && [400, 401, 403, 404, 409, 422].includes(error.status)
  return {
    uncertain: !rejected,
    conflict: error instanceof ApiError && error.status === 409,
    message: bookingTransactionFailure(error),
  }
}
