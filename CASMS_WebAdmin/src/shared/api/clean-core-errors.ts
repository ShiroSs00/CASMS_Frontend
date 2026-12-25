/**
 * Clean Core canonical error normalization (CC-FE-01F -> P01-A V25).
 * Handles BE CoreApiErrors ({ status, error }), FleetRuleViolation ({ status, error, code }),
 * IamRuleViolationException ({ status, error, code, message, blockers[] }),
 * and structured ITX issues[] without inventing codes or exposing raw HTML/SQL.
 */

export type CleanCoreErrorKind = 'http' | 'network' | 'timeout' | 'abort' | 'malformed' | 'config'
export type CleanCoreErrorContext =
  | 'login'
  | 'register'
  | 'activate'
  | 'me'
  | 'change-password'
  | 'asset'
  | 'admin-users'
  | 'assignments'
  | 'default'

export type CleanCoreStructuredIssue = {
  code?: string
  severity?: string
  field?: string | null
  message?: string | null
}

export type CleanCoreOperationalBlocker = {
  entityType: string
  entityId: string
  entityCode: string
  assignmentType: string
  entityStatus: string
  reason: string
}

export class CleanCoreApiError extends Error {
  readonly status: number
  readonly kind: CleanCoreErrorKind
  readonly code?: string
  readonly issues?: readonly CleanCoreStructuredIssue[]
  readonly blockers?: readonly CleanCoreOperationalBlocker[]
  readonly retryableRead: boolean

  constructor(params: {
    message: string
    status: number
    kind: CleanCoreErrorKind
    code?: string
    issues?: readonly CleanCoreStructuredIssue[]
    blockers?: readonly CleanCoreOperationalBlocker[]
    retryableRead?: boolean
  }) {
    super(params.message)
    this.name = 'CleanCoreApiError'
    this.status = params.status
    this.kind = params.kind
    this.code = params.code
    this.issues = params.issues
    this.blockers = params.blockers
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

function extractSafeBlockers(raw: unknown): readonly CleanCoreOperationalBlocker[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: CleanCoreOperationalBlocker[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    if (
      typeof item.entityType === 'string'
      && typeof item.entityId === 'string'
      && typeof item.entityCode === 'string'
      && typeof item.assignmentType === 'string'
      && typeof item.entityStatus === 'string'
      && typeof item.reason === 'string'
    ) {
      out.push({
        entityType: item.entityType,
        entityId: item.entityId,
        entityCode: item.entityCode,
        assignmentType: item.assignmentType,
        entityStatus: item.entityStatus,
        reason: item.reason,
      })
    }
  }
  return out.length > 0 ? out : undefined
}

export function mapCleanCoreHttpMessage(status: number, context: CleanCoreErrorContext, code?: string): string {
  if (status === 409 && code) {
    switch (code) {
      case 'LAST_ACTIVE_ADMIN':
        return 'Không thể thực hiện vì đây là tài khoản Quản trị hệ thống đang hoạt động duy nhất.'
      case 'OPERATIONAL_BLOCKER':
        return 'Tài khoản đang nắm giữ phân công vận hành còn hiệu lực. Cần Quản lý vận hành bàn giao trước khi tiếp tục.'
      case 'ACCOUNT_DISABLED':
        return 'Không thể đổi vai trò của tài khoản đang bị vô hiệu hóa. Hãy kích hoạt lại tài khoản trước.'
      case 'ACCOUNT_PENDING_ACTIVATION':
        return 'Tài khoản đang chờ kích hoạt và phải hoàn tất kích hoạt bằng mã mời hợp lệ.'
      case 'CREDENTIAL_REQUIRED':
        return 'Không thể kích hoạt lại tài khoản chưa thiết lập mật khẩu hợp lệ.'
      case 'SUPPLIER_INACTIVE':
        return 'Không thể kích hoạt lại tài khoản Đối tác cung ứng khi đơn vị cung ứng liên kết không ở trạng thái hoạt động.'
      default:
        break
    }
  }
  if (context === 'login' && status === 401) {
    return 'Tên đăng nhập hoặc mật khẩu không đúng, hoặc tài khoản chưa được kích hoạt.'
  }
  if (context === 'change-password' && status === 401) {
    return 'Mật khẩu hiện tại không đúng. Vui lòng kiểm tra lại.'
  }
  if (context === 'change-password' && status === 400) {
    return 'Mật khẩu mới chưa đáp ứng yêu cầu bảo mật (tối thiểu 12 ký tự và khác mật khẩu hiện tại).'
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
  if (context === 'asset' && status === 404) {
    return 'Phiên bản mô hình này chưa có tệp mô hình 3D hoặc không tồn tại.'
  }
  if (context === 'admin-users' && status === 409) {
    return 'Tên đăng nhập đã tồn tại hoặc trạng thái tài khoản không cho phép thao tác này.'
  }
  if (context === 'admin-users' && status === 404) {
    return 'Không tìm thấy tài khoản, đối tác cung ứng đang hoạt động, hoặc trạng thái tài khoản không hỗ trợ thao tác này.'
  }
  if (context === 'assignments' && status === 403) {
    return 'Vai trò hiện tại không có quyền tra cứu danh sách ứng viên cho vai trò mục tiêu này.'
  }
  if (status === 400) return 'Dữ liệu gửi lên chưa hợp lệ. Vui lòng kiểm tra lại các trường thông tin.'
  if (status === 401) return 'Phiên đăng nhập đã hết hạn hoặc không còn hợp lệ. Vui lòng đăng nhập lại.'
  if (status === 403) return 'Bạn không có quyền truy cập hoặc thực hiện thao tác trên tài nguyên này.'
  if (status === 404) return 'Không tìm thấy tài nguyên yêu cầu hoặc tài nguyên không khả dụng.'
  if (status === 409) return 'Xung đột dữ liệu hoặc phiên bản đã thay đổi. Vui lòng tải lại dữ liệu mới nhất trước khi thử lại.'
  if (status === 413) return 'Tệp tải lên vượt quá giới hạn dung lượng cho phép của máy chủ hoặc cổng kết nối.'
  if (status === 428) return 'Thiếu thông tin phiên bản đồng bộ của hồ sơ. Vui lòng tải lại dữ liệu mới nhất trước khi thực hiện lại.'
  if (status === 422) {
    return code
      ? 'Yêu cầu không đáp ứng quy tắc nghiệp vụ hiện hành. Vui lòng kiểm tra lại điều kiện áp dụng.'
      : 'Dữ liệu không đáp ứng quy tắc nghiệp vụ. Vui lòng kiểm tra lại.'
  }
  if (status === 503) return 'Dịch vụ hoặc hạ tầng liên quan hiện tạm thời chưa sẵn sàng. Vui lòng thử lại sau.'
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
  let blockers: readonly CleanCoreOperationalBlocker[] | undefined
  const isJson = Boolean(contentType && contentType.toLowerCase().includes('application/json'))

  if (isJson && rawBody.trim()) {
    try {
      const parsed: unknown = JSON.parse(rawBody)
      if (isRecord(parsed)) {
        if (typeof parsed.code === 'string' && parsed.code.trim()) {
          code = parsed.code.trim()
        }
        issues = extractSafeIssues(parsed.issues)
        blockers = extractSafeBlockers(parsed.blockers)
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
    blockers,
    retryableRead: status === 503 || status >= 500,
  })
}
