import { ApiError } from '@/shared/api'

/** Customer copy is selected from reviewed codes; never render an arbitrary server message. */
export function bookingTransactionFailure(error:unknown) {
  if(error instanceof ApiError){
    if(error.code==='FARE_CATEGORY_CAPACITY_UNAVAILABLE')return 'Hạng cabin này không còn đủ phòng phù hợp cho các nhóm đã chọn. Vui lòng chọn lại hạng phòng hoặc cách bố trí nhóm.'
    if(error.code==='BOOKING_CONTRACT_FORBIDDEN')return 'Tài khoản không có quyền chấp nhận hợp đồng cho đặt chỗ này.'
    if(error.code==='BOOKING_CONTRACT_REQUIRED')return 'Đặt chỗ chưa có hồ sơ hợp đồng để xác nhận.'
    if(error.code==='CONTRACT_CANCELLED')return 'Hợp đồng đã bị hủy và không thể chấp nhận lại.'
    if(error.code==='CONTRACT_ALREADY_ACCEPTED_CONFLICT')return 'Hợp đồng đã được chấp nhận với chứng từ khác; không thể ghi đè.'
    if(error.code==='DOCUMENT_REFERENCE_REQUIRED')return 'Cần nhập mã hồ sơ bản ký hợp đồng.'
    if(error.code==='PASSENGER_MISMATCH')return 'Người ký hợp đồng phải là hành khách đang tham gia trong đặt chỗ này.'
    if(error.code==='RECOVERY_IN_PROGRESS')return 'Yêu cầu đặt chỗ vẫn đang xử lý. Kiểm tra kết quả sau; không tạo lại đặt chỗ.'
    if(error.code==='RECOVERY_NOT_FOUND')return 'Chưa tìm thấy kết quả cho mã giao dịch này. Vui lòng đối chiếu trước khi tạo đặt chỗ khác.'
    if(['FORBIDDEN_RECOVERY','RECOVERY_OWNERSHIP_REQUIRED','QUOTE_OWNERSHIP_MISMATCH'].includes(error.code??''))return 'Không có quyền xác thực cho báo giá hoặc giao dịch đặt chỗ này. Kiểm tra lại phiên đăng nhập hoặc liên hệ hỗ trợ.'
    if(error.code==='RECOVERY_UNAVAILABLE')return 'Dữ liệu phục hồi đặt chỗ chưa sẵn sàng để đối chiếu. Liên hệ bộ phận hỗ trợ trước khi tạo đặt chỗ khác.'
    if(error.code==='IDEMPOTENCY_KEY_REQUIRED')return 'Thiếu mã chống trùng giao dịch (Idempotency-Key). Vui lòng tải lại bước xác nhận.'
    if(error.code==='IDEMPOTENCY_CONFLICT')return 'Mã giao dịch đã được dùng cho yêu cầu khác hoặc đang xử lý song song. Kiểm tra kết quả trước khi thử lại.'
    if(error.code==='BUSINESS_POLICY_REQUIRED')return 'Hiện chưa thể phát hành báo giá hoặc nhận đặt chỗ cho lựa chọn này. Vui lòng thử lại sau hoặc liên hệ bộ phận hỗ trợ.'
    if(['SALE_SUSPENDED','CRUISE_SALE_STOPPED'].includes(error.code??''))return 'Chuyến khởi hành đang tạm dừng nhận đặt chỗ mới. Thông tin bạn đã nhập vẫn được giữ.'
    if(error.code==='CABIN_ONLY_SELECTION_INVALID')return 'Lựa chọn phòng độc lập không hợp lệ. Chỉ chọn cabin vật lý trống nguyên phòng và không kèm gói.'
    if(error.code==='CABIN_ROOM_UNAVAILABLE')return 'Phòng vừa chọn không còn trống nguyên phòng. Danh sách phòng đã được làm mới — vui lòng chọn phòng khác.'
    if(error.code==='CABIN_ROOM_RATE_NOT_APPROVED')return 'Loại phòng đã chọn chưa có giá VND V3 được phê duyệt.'
    if(error.code==='CABIN_ROOM_DUPLICATE')return 'Danh sách phòng có phòng bị chọn trùng. Kiểm tra lại phân bổ phòng trước khi thử lại.'
    if(error.code==='CABIN_ROOM_RATE_STALE')return 'Giá phòng đã thay đổi so với lúc xem trước. Vui lòng rà soát lại báo giá mới.'
    if(error.code==='CABIN_OVERCAPACITY')return 'Số khách trong phòng vượt quá sức chứa cho phép.'
    if(error.code==='SERVICE_PACKAGE_NOT_AVAILABLE')return 'Gói dịch vụ bổ sung không còn mở bán cho chuyến khởi hành này.'
    if(error.code==='SERVICE_PACKAGE_QUOTA_EXHAUSTED')return 'Gói dịch vụ bổ sung đã hết lượt bán. Vui lòng chọn gói khác hoặc bỏ chọn.'
    if(error.code==='SERVICE_PACKAGE_REVISION_MISMATCH')return 'Giá hoặc điều kiện gói dịch vụ vừa cập nhật. Danh mục đã được tải lại để bạn chọn lại.'
    if(['PACKAGE_VOUCHER_INVALID','PACKAGE_VOUCHER_EXPIRED','PACKAGE_VOUCHER_NOT_APPLICABLE'].includes(error.code??''))return 'Mã ưu đãi gói dịch vụ không hợp lệ, đã hết hạn hoặc không áp dụng cho gói đã chọn.'
    if(['INSURANCE_OPTIONAL_NOT_AVAILABLE','INSURANCE_OPTIONAL_RETIRED'].includes(error.code??''))return 'Gói bảo hiểm bổ sung đã chọn không còn hiệu lực cho chuyến khởi hành này.'
    if(['FARE_QUOTED_PRICE_STALE','QUOTE_INVALIDATED','QUOTE_POLICY_MISMATCH','QUOTE_SELECTION_MISMATCH','QUOTE_EXPIRED','QUOTE_ALREADY_COMMITTED','FARE_OFFER_INELIGIBLE','FARE_OFFER_NOT_AVAILABLE','PACKAGE_NOT_AVAILABLE_FOR_CRUISE','PACKAGE_NOT_ACTIVE'].includes(error.code??''))return 'Giá hoặc điều kiện của lựa chọn đã thay đổi. Kiểm tra lại hành trình và phòng trước khi yêu cầu báo giá mới.'
    if(error.code==='PRIMARY_EMAIL_REQUIRED')return 'Cần nhập email của hành khách đại diện để tiếp nhận đặt chỗ và hướng dẫn hợp đồng.'
    if(error.code==='PASSENGER_ACCOUNT_REQUIRED')return 'Email liên hệ này không thể dùng để đặt chỗ hành khách. Vui lòng sử dụng email hành khách hợp lệ khác.'
    if(error.code==='BOOKING_EMAIL_REQUIRED')return 'Đặt chỗ cần có email liên hệ hợp lệ của hành khách đại diện.'
    if(error.code==='PASSENGER_IDENTITY_MISMATCH')return 'Thông tin định danh (họ tên, ngày sinh hoặc số giấy tờ) không khớp với hồ sơ hành khách đã lưu. Hãy để trống các trường tùy chọn để dùng lại hồ sơ cũ, hoặc bấm "Dùng hồ sơ của tôi" / cập nhật hồ sơ trước khi đặt.'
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
  // Ambiguous idempotency/in-progress 409 conflicts (RECOVERY_IN_PROGRESS,
  // IDEMPOTENCY_CONFLICT, RECOVERY_UNAVAILABLE, QUOTE_ALREADY_COMMITTED),
  // timeouts, or 5xx responses may follow an accepted or in-flight commit
  // and MUST preserve original pending recovery.
  const ambiguousCommit = error instanceof ApiError && Boolean(error.code) && AMBIGUOUS_COMMIT_CODES.has(error.code!)
  const rejected = !ambiguousCommit && error instanceof ApiError && [400, 401, 403, 404, 409, 422].includes(error.status)
  return {
    uncertain: !rejected,
    conflict: error instanceof ApiError && error.status === 409,
    message: bookingTransactionFailure(error),
  }
}
