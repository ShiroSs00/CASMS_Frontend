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
  readonly issues?: readonly CleanCoreStructuredIssue[]
  readonly retryableRead: boolean

  constructor(params: {
    message: string
    status: number
    kind: CleanCoreErrorKind
    code?: string
    issues?: readonly CleanCoreStructuredIssue[]
    retryableRead?: boolean
  }) {
    super(params.message)
    this.name = 'CleanCoreApiError'
    this.status = params.status
    this.kind = params.kind
    this.code = params.code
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
  if (context === 'login' && status === 401) {
    return 'Tên đăng nhập hoặc mật khẩu không đúng, hoặc tài khoản chưa được kích hoạt.'
  }
  if (context === 'register' && status === 409) {
    return 'Tên đăng nhập đã tồn tại. Vui lòng chọn tên đăng nhập khác.'
  }
  if (context === 'register' && status === 400) {
    return 'Thông tin đăng ký chưa hợp lệ. Kiểm tra tên đăng nhập và mật khẩu tối thiểu 12 ký tự.'
  }
  if (context === 'activate' && status === 400) {
    return 'Liên kết hoặc mã kích hoạt không hợp lệ, đã hết hạn hoặc đã được sử dụng.'
  }
  if (context === 'phone-auth' && status === 400) {
    return 'Thông tin xác minh hoặc mã OTP chưa hợp lệ hoặc đã hết hạn. Vui lòng kiểm tra lại.'
  }
  if (context === 'phone-auth' && status === 409) {
    return 'Số điện thoại này đã được đăng ký hoặc đang chờ xử lý. Vui lòng đăng nhập hoặc khôi phục mật khẩu.'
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
  let issues: readonly CleanCoreStructuredIssue[] | undefined
  const isJson = Boolean(contentType && contentType.toLowerCase().includes('application/json'))

  if (isJson && rawBody.trim()) {
    try {
      const parsed: unknown = JSON.parse(rawBody)
      if (isRecord(parsed)) {
        if (typeof parsed.code === 'string' && parsed.code.trim()) {
          code = parsed.code.trim()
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
    issues,
    retryableRead: status === 503 || status >= 500,
  })
}
