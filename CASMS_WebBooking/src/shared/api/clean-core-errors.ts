/**
 * Clean Core canonical error normalization (CC-FE-01F).
 * Handles BE CoreApiErrors ({ status, error }), FleetRuleViolation ({ status, error, code }),
 * and future structured ITX issues[] without inventing codes or exposing raw HTML/SQL.
 */

export type CleanCoreErrorKind = 'http' | 'network' | 'timeout' | 'abort' | 'malformed' | 'config'
export type CleanCoreErrorContext =
  | 'login'
  | 'register'
  | 'activate'
  | 'change-password'
  | 'me'
  | 'asset'
  | 'quote'
  | 'booking'
  | 'cancel'
  | 'profile'
  | 'claim'
  | 'qr'
  | 'phone-auth'
  | 'default'

export type CleanCoreStructuredIssue = {
  code?: string
  severity?: string
  field?: string | null
  message?: string | null
}

export class CleanCoreApiError extends Error {
  readonly status: number
  readonly kind: CleanCoreErrorKind
  readonly code?: string
  readonly field?: string
  readonly correlationId?: string
  readonly issues?: readonly CleanCoreStructuredIssue[]
  readonly retryableRead: boolean

  constructor(params: {
    message: string
    status: number
    kind: CleanCoreErrorKind
    code?: string
    field?: string
    correlationId?: string
    issues?: readonly CleanCoreStructuredIssue[]
    retryableRead?: boolean
  }) {
    super(params.message)
    this.name = 'CleanCoreApiError'
    this.status = params.status
    this.kind = params.kind
    this.code = params.code
    this.field = params.field
    this.correlationId = params.correlationId
    this.issues = params.issues
    this.retryableRead = params.retryableRead ?? false
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function extractSafeIssues(raw: unknown): readonly CleanCoreStructuredIssue[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: CleanCoreStructuredIssue[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    out.push({
      code: typeof item.code === 'string' ? item.code : undefined,
      severity: typeof item.severity === 'string' ? item.severity : undefined,
      field: typeof item.field === 'string' ? item.field : null,
      message: typeof item.suggestion === 'string' ? item.suggestion : typeof item.message === 'string' ? item.message : null,
    })
  }
  return out.length > 0 ? out : undefined
}

export function mapCleanCoreHttpMessage(status: number, context: CleanCoreErrorContext, code?: string): string {
  // Explicit BE BookingRuleViolation / P04 error codes (never echo raw server strings)
  switch (code) {
    case 'PASSENGER_INVALID':
      return 'Thông tin hành khách hoặc email liên hệ chưa hợp lệ. Vui lòng kiểm tra mục được đánh dấu.'
    case 'BOOKING_ROOMS_INVALID':
      return 'Danh sách phòng đã chọn chưa hợp lệ (phòng trống, trùng hoặc chưa phân bổ). Vui lòng quay lại kiểm tra phân bổ phòng.'
    case 'ROOM_OCCUPANCY_INVALID':
      return 'Số hành khách phân bổ cho phòng không nằm trong giới hạn cho phép của loại phòng. Dữ liệu đã nhập vẫn được giữ nguyên.'
    case 'CABIN_UNAVAILABLE':
      return 'Một hoặc nhiều phòng bạn chọn vừa hết chỗ. Hệ thống sẽ cập nhật phòng còn trống và giữ lại thông tin hành khách đã nhập.'
    case 'CRUISE_CAPACITY_EXCEEDED':
      return 'Số lượng hành khách vượt quá sức chứa còn lại của chuyến. Vui lòng điều chỉnh số khách hoặc chọn chuyến khác.'
    case 'OFFERING_CAPACITY_EXCEEDED':
      return 'Gói dịch vụ đã chọn hiện không đủ sức chứa cho số lượng hành khách này. Vui lòng xem gói khác hoặc điều chỉnh số khách.'
    case 'SALE_UNAVAILABLE':
      return 'Chuyến du thuyền này hiện đã ngừng nhận đặt chỗ mới. Vui lòng quay lại danh sách chuyến.'
    case 'IDEMPOTENCY_CONFLICT':
      return 'Yêu cầu đặt chỗ trước đó có thông tin khác với lần gửi này. Vui lòng kiểm tra mục Đơn tôi đặt trước khi tạo yêu cầu mới.'
    case 'HOLD_EXPIRED':
      return 'Thời hạn giữ chỗ của đơn đã kết thúc. Hệ thống đang cập nhật trạng thái mới nhất của đơn.'
    case 'STALE_REVISION':
      return 'Đơn đặt chỗ vừa được cập nhật ở nơi khác. Hệ thống đã tải lại thông tin mới nhất, vui lòng kiểm tra lại trước khi thao tác.'
    case 'QR_UNAVAILABLE':
      return 'Mã QR hành khách hiện không còn khả dụng cho chuyến hoặc hành khách này. Hệ thống sẽ tải lại trạng thái mới nhất.'
    case 'PAYMENT_UNAVAILABLE':
      return 'Hệ thống thanh toán hiện tạm gián đoạn nên chưa thể tạo đơn giữ chỗ mới. Lựa chọn và giá tham khảo của bạn vẫn được giữ nguyên, vui lòng thử lại sau.'
    case 'PAYMENT_EXCEPTION_REQUIRES_RECONCILIATION':
      return 'Đơn đặt chỗ đang có giao dịch ngoại lệ cần bộ phận tài chính đối soát nên không thể tự hủy. Vui lòng liên hệ bộ phận hỗ trợ kèm mã đơn.'
    case 'REVISION_CONFLICT':
      return 'Dữ liệu vừa được cập nhật ở phiên khác. Vui lòng tải lại thông tin mới nhất trước khi thử lại.'
    case 'INVALID_REVISION':
      return 'Thông tin phiên bản đồng bộ không hợp lệ. Vui lòng tải lại trang.'
    case 'INVALID_STATE_TRANSITION':
      return 'Trạng thái hiện tại không cho phép thực hiện thao tác này. Vui lòng tải lại để xem trạng thái mới nhất.'
    case 'ALREADY_LINKED':
      return 'Hành khách này đã được liên kết với tài khoản của bạn. Hệ thống đang cập nhật danh sách chuyến đi.'
    case 'OTP_RESEND_COOLDOWN':
      return 'Bạn vừa yêu cầu mã xác minh. Vui lòng chờ hết thời gian giãn cách trước khi gửi lại.'
    case 'INVALID_DATE_OF_BIRTH':
      return 'Ngày sinh không hợp lệ (không thể nằm trong tương lai). Vui lòng kiểm tra lại.'
    default:
      break
  }

  if (context === 'login' && status === 401) {
    return 'Tên đăng nhập hoặc mật khẩu không đúng, hoặc tài khoản chưa được kích hoạt.'
  }
  if (context === 'login' && status === 429) {
    return 'Bạn đã đăng nhập sai quá nhiều lần. Tài khoản tạm khóa đăng nhập trong ít phút, vui lòng thử lại sau.'
  }
  if (context === 'register' && status === 409) {
    return 'Tên đăng nhập đã tồn tại. Vui lòng chọn tên đăng nhập khác.'
  }
  if (context === 'register' && status === 400) {
    return 'Thông tin đăng ký chưa hợp lệ. Kiểm tra số điện thoại/tên đăng nhập và mật khẩu tối thiểu 12 ký tự.'
  }
  if (context === 'activate' && status === 400) {
    return 'Liên kết hoặc mã kích hoạt không hợp lệ, đã hết hạn hoặc đã được sử dụng.'
  }
  if (context === 'activate' && status === 403) {
    return 'Tài khoản hành khách cần kích hoạt bằng mã OTP gửi về số điện thoại đã đăng ký.'
  }
  if (context === 'change-password' && status === 401) {
    return 'Mật khẩu hiện tại không đúng. Vui lòng kiểm tra lại.'
  }
  if (context === 'change-password' && status === 400) {
    return 'Mật khẩu mới chưa đáp ứng yêu cầu bảo mật (tối thiểu 12 ký tự và khác mật khẩu hiện tại).'
  }
  if (context === 'phone-auth' && status === 400) {
    return 'Thông tin xác minh hoặc mã OTP chưa hợp lệ hoặc đã hết hạn. Vui lòng kiểm tra lại.'
  }
  if (context === 'phone-auth' && status === 409) {
    return 'Số điện thoại này đã được đăng ký hoặc đang chờ kích hoạt. Vui lòng đăng nhập, kích hoạt tài khoản bằng OTP hoặc khôi phục mật khẩu.'
  }
  if (context === 'booking' && status === 409) {
    return 'Tình trạng phòng, gói dịch vụ hoặc trạng thái chuyến vừa thay đổi. Vui lòng tải lại để kiểm tra trước khi xác nhận.'
  }
  if (context === 'booking' && status === 422) {
    return 'Thông tin phân bổ phòng hoặc hành khách chưa đáp ứng quy tắc của chuyến. Vui lòng kiểm tra lại từng mục.'
  }
  if (context === 'booking' && status === 503) {
    return 'Hệ thống tạm dừng tiếp nhận giữ chỗ mới. Lựa chọn của bạn vẫn được giữ nguyên, vui lòng kiểm tra lại sau.'
  }
  if (context === 'cancel' && status === 409) {
    return 'Trạng thái đơn đặt chỗ vừa thay đổi (có thể đã được thanh toán hoặc hết hạn). Hệ thống đã tải lại thông tin mới nhất.'
  }
  if (context === 'profile' && status === 409) {
    return 'Hồ sơ của bạn vừa được cập nhật ở nơi khác. Vui lòng tải lại dữ liệu mới nhất trước khi lưu.'
  }
  if (context === 'claim' && status === 400) {
    return 'Mã xác minh chưa đúng hoặc đã hết hạn. Vui lòng kiểm tra lại.'
  }
  if (status === 400) return 'Dữ liệu gửi lên chưa hợp lệ. Vui lòng kiểm tra lại các trường thông tin.'
  if (status === 401) return 'Phiên đăng nhập đã hết hạn hoặc không còn hợp lệ. Vui lòng đăng nhập lại.'
  if (status === 403) return 'Bạn không có quyền truy cập hoặc thực hiện thao tác trên tài nguyên này.'
  if (status === 404) return 'Không tìm thấy thông tin yêu cầu hoặc nội dung hiện không khả dụng.'
  if (status === 409) return 'Dữ liệu đã thay đổi hoặc xảy ra xung đột. Vui lòng tải lại trước khi thử lại.'
  if (status === 422) {
    return code
      ? 'Yêu cầu không đáp ứng quy tắc nghiệp vụ hiện hành. Vui lòng kiểm tra lại.'
      : 'Dữ liệu không đáp ứng quy tắc nghiệp vụ. Vui lòng kiểm tra lại.'
  }
  if (status === 429) return 'Bạn đang gửi quá nhiều yêu cầu trong thời gian ngắn. Vui lòng chờ một lát rồi thử lại.'
  if (status === 503) return 'Dịch vụ hiện tạm thời chưa sẵn sàng. Vui lòng thử lại sau.'
  if (status >= 500) return 'Hệ thống đang gặp sự cố tạm thời. Vui lòng thử lại sau ít phút.'
  return 'Yêu cầu chưa thể thực hiện lúc này. Vui lòng thử lại sau.'
}

export function parseCleanCoreHttpError(
  status: number,
  rawBody: string,
  contentType: string | null,
  context: CleanCoreErrorContext = 'default',
): CleanCoreApiError {
  let code: string | undefined
  let field: string | undefined
  let correlationId: string | undefined
  let issues: readonly CleanCoreStructuredIssue[] | undefined
  const isJson = Boolean(contentType && contentType.toLowerCase().includes('application/json'))

  if (isJson && rawBody.trim()) {
    try {
      const parsed: unknown = JSON.parse(rawBody)
      if (isRecord(parsed)) {
        if (typeof parsed.code === 'string' && parsed.code.trim()) {
          code = parsed.code.trim()
        }
        if (typeof parsed.field === 'string' && parsed.field.trim()) {
          field = parsed.field.trim()
        }
        if (typeof parsed.correlationId === 'string' && parsed.correlationId.trim()) {
          correlationId = parsed.correlationId.trim()
        }
        issues = extractSafeIssues(parsed.issues)
      }
    } catch {
      // Ignore malformed error body; never echo raw HTML/SQL text to UI.
    }
  }

  return new CleanCoreApiError({
    message: mapCleanCoreHttpMessage(status, context, code),
    status,
    kind: 'http',
    code,
    field,
    correlationId,
    issues,
    retryableRead: status === 503 || status >= 500,
  })
}
