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
  readonly field?: string
  readonly serverToday?: string
  readonly maxAllowed?: number
  readonly correlationId?: string
  readonly issues?: readonly CleanCoreStructuredIssue[]
  readonly blockers?: readonly CleanCoreOperationalBlocker[]
  readonly retryableRead: boolean

  constructor(params: {
    message: string
    status: number
    kind: CleanCoreErrorKind
    code?: string
    field?: string
    serverToday?: string
    maxAllowed?: number
    correlationId?: string
    issues?: readonly CleanCoreStructuredIssue[]
    blockers?: readonly CleanCoreOperationalBlocker[]
    retryableRead?: boolean
  }) {
    super(params.message)
    this.name = 'CleanCoreApiError'
    this.status = params.status
    this.kind = params.kind
    this.code = params.code
    this.field = params.field
    this.serverToday = params.serverToday
    this.maxAllowed = params.maxAllowed
    this.correlationId = params.correlationId
    this.issues = params.issues
    this.blockers = params.blockers
    this.retryableRead = params.retryableRead ?? false
  }
}

function formatServerDateVi(isoDate?: string): string | null {
  if (!isoDate) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim())
  if (!m) return null
  return `${m[3]}/${m[2]}/${m[1]}`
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

export function mapCleanCoreHttpMessage(
  status: number,
  context: CleanCoreErrorContext,
  code?: string,
  meta?: { field?: string; serverToday?: string; maxAllowed?: number },
): string {
  if (code) {
    const safeField = meta?.field?.trim()
    const todayVi = formatServerDateVi(meta?.serverToday)
    switch (code) {
      // IAM 409 codes
      case 'LAST_ACTIVE_ADMIN':
        return 'Không thể thực hiện vì đây là tài khoản Quản trị hệ thống đang hoạt động duy nhất.'
      case 'OPERATIONAL_BLOCKER':
        return context === 'admin-users'
          ? 'Tài khoản đang nắm giữ phân công vận hành còn hiệu lực. Cần Quản lý vận hành bàn giao trước khi tiếp tục.'
          : 'Không thể thực hiện vì mục này đang gắn với chuyến du thuyền hoặc lịch trình vận hành đang hiệu lực. Vui lòng rà soát các ràng buộc liên quan trước khi tiếp tục.'
      case 'PASSENGER_SELF_SERVICE_REQUIRED':
        return 'Tài khoản Hành khách chỉ được đăng ký và kích hoạt tự phục vụ trên cổng đặt chỗ, không thể tạo hoặc đặt lại từ màn hình quản trị.'
      case 'ACCOUNT_DISABLED':
        return 'Không thể đổi vai trò của tài khoản đang bị vô hiệu hóa. Hãy kích hoạt lại tài khoản trước.'
      case 'ACCOUNT_PENDING_ACTIVATION':
        return 'Tài khoản đang chờ kích hoạt và phải hoàn tất kích hoạt bằng mã mời hợp lệ.'
      case 'CREDENTIAL_REQUIRED':
        return 'Không thể kích hoạt lại tài khoản chưa thiết lập mật khẩu hợp lệ.'
      case 'SUPPLIER_INACTIVE':
        return 'Không thể kích hoạt lại tài khoản Đối tác cung ứng khi đơn vị cung ứng liên kết không ở trạng thái hoạt động.'
      case 'PASSENGER_ROLE_IMMUTABLE':
        return 'Vai trò Hành khách là cố định và không thể chuyển đổi qua lại với vai trò nội bộ hoặc đối tác cung ứng.'
      case 'INVALID_EMAIL':
        return 'Địa chỉ email không đúng định dạng hợp lệ (ví dụ: ten@ocevie.vn).'
      case 'CABIN_TYPE_CODE_EXISTS':
        return 'Mã hạng phòng này đã tồn tại trong danh mục. Vui lòng chọn mã khác.'
      // BE-H03: Ship Model 3D Bundle Import
      case 'ZIP_EMPTY_OR_TOO_LARGE':
        return 'Tệp nén .zip đang rỗng hoặc vượt quá giới hạn giải nén 64 MiB.'
      case 'ZIP_TOO_MANY_ENTRIES':
        return 'Tệp nén .zip chứa quá nhiều tệp con (giới hạn tối đa 100 tệp).'
      case 'ZIP_DUPLICATE_ENTRY':
        return 'Tệp nén .zip có đường dẫn tệp bên trong bị trùng lặp.'
      case 'MANIFEST_MISSING':
        return 'Không tìm thấy tệp manifest.json ở thư mục gốc của gói .zip.'
      case 'MANIFEST_INVALID_JSON':
        return 'Tệp manifest.json không đúng định dạng JSON hợp lệ hoặc thiếu trường bắt buộc.'
      case 'GLB_MISSING_OR_INVALID':
        return 'Tệp mô hình 3D (.glb) bị thiếu hoặc không đạt chuẩn glTF 2.0 nhị phân.'
      case 'GLB_SHA256_MISMATCH':
        return 'Mã kiểm tra SHA-256 của tệp .glb không khớp với giá trị khai báo trong manifest.json.'
      case 'SCENE_NODE_UNREACHABLE':
        return safeField
          ? `Node cảnh 3D "${safeField}" trong manifest.json không tồn tại trong cảnh hoạt động của tệp .glb.`
          : 'Có node boong/khu vực/phòng trong manifest.json không tồn tại trong cảnh hoạt động của tệp .glb.'
      // BE-H03 / BE-H05: Fleet Models & Ships
      case 'MODEL_CODE_ALREADY_EXISTS':
        return 'Mã mô hình tàu đã tồn tại trong thư viện. Vui lòng chọn mã khác hoặc nhập phiên bản mới cho mô hình hiện có.'
      case 'MODEL_RETIRED':
        return 'Mô hình tàu đã ngừng sử dụng nên không thể thực hiện thao tác này.'
      case 'MODEL_IN_USE_BY_ACTIVE_SHIPS':
        return 'Không thể ngừng mô hình vì vẫn còn tàu đang khai thác gắn với mô hình này.'
      case 'MODEL_IN_USE_BY_ACTIVE_CRUISES':
        return 'Không thể ngừng mô hình vì vẫn còn chuyến du thuyền liên kết.'
      case 'SHIP_CODE_ALREADY_EXISTS':
        return 'Mã tàu đã tồn tại. Vui lòng nhập mã tàu khác.'
      case 'REGISTRATION_NUMBER_ALREADY_EXISTS':
        return 'Số đăng ký tàu này đã tồn tại trong cùng quốc gia đăng ký.'
      case 'INVALID_REGISTRATION_NUMBER':
        return 'Số đăng ký tàu phải gồm 2–60 ký tự in hoa (A–Z, 0–9, _, ., -), không chứa khoảng trắng.'
      case 'INVALID_REGISTRATION_COUNTRY':
        return 'Mã quốc gia đăng ký tàu không hợp lệ (cần mã ISO 2 ký tự hợp lệ, ví dụ: VN, SG).'
      case 'INVALID_PORT_COUNTRY':
        return 'Mã quốc gia của cảng phải gồm đúng 2 chữ cái viết hoa theo chuẩn ISO (ví dụ: VN, SG).'
      // V47 Fleet Standard, Maintenance & Placement codes
      case 'MAINTENANCE_OVERLAPS_COMMITTED_CRUISE':
        return 'Khung thời gian bảo trì bị trùng với chuyến du thuyền đang chờ phê duyệt, đã phê duyệt hoặc đang vận hành.'
      case 'STANDARD_APPROVED_PROFILE_IMMUTABLE':
        return 'Không thể hạ trạng thái cấu hình phòng đã phê duyệt khi phiên bản mô hình đang là mẫu chuẩn đã duyệt.'
      case 'ACTIVITY_AREA_MODEL_MISMATCH':
        return 'Khu vực trên tàu không khớp phiên bản mô hình hiện hành của tàu. Vui lòng tải lại danh sách khu vực.'
      case 'SHORE_PORT_DESTINATION_MISMATCH':
        return 'Điểm đến trên bờ không thuộc cảng của điểm dừng đã chọn.'
      case 'PORT_SCOPE_MISMATCH':
        return 'Không thể đổi phạm vi quốc gia khi hải trình vẫn còn cảng dừng không thuộc quốc gia mới. Vui lòng cập nhật lại các điểm dừng trước.'
      case 'SALE_CLOSE_AFTER_DEPARTURE':
        return 'Thời điểm đóng bán không thể sau thời điểm khởi hành của chuyến.'
      case 'OFFERING_UPDATE_WINDOW_CONFLICT':
        return 'Không thể cập nhật dịch vụ vì xung đột với các khung phục vụ hiện có của chuyến.'
      case 'HISTORICAL_CABIN_IMMUTABLE':
        return 'Phòng thuộc phiên bản mô hình lịch sử nên không thể chỉnh sửa.'
      case 'MODEL_CABIN_REQUIRED':
        return 'Tàu sử dụng mô hình chuẩn bắt buộc liên kết phòng với mã phòng trên mô hình.'
      case 'CABIN_PROFILE_UNAPPROVED':
        return 'Cấu hình phòng trên phiên bản mô hình chưa được phê duyệt chuẩn.'
      case 'CABIN_TYPE_MODEL_MISMATCH':
        return 'Hạng phòng đã chọn không nằm trong danh mục hạng phòng tương thích với phiên bản mô hình của tàu.'
      case 'CABIN_TYPE_INACTIVE':
        return 'Hạng phòng đã ngừng áp dụng nên không thể gán mới.'
      case 'CABIN_TYPE_IN_USE':
        return 'Không thể ngừng áp dụng hạng phòng vì vẫn còn mô hình tàu, phòng trên tàu hoặc chuyến du thuyền đang sử dụng.'
      case 'POS_DEVICE_NOT_ACTIVE':
        return 'Thiết bị POS hiện không ở trạng thái hoạt động nên không thể cập nhật phạm vi dịch vụ.'
      case 'ALREADY_LINKED':
        return 'Tài khoản này đã được liên kết với hành khách trong chuyến đi.'
      case 'OTP_RESEND_COOLDOWN':
        return 'Bạn vừa yêu cầu gửi mã xác minh. Vui lòng chờ hết thời gian giãn cách trước khi gửi lại.'
      case 'MODEL_CABIN_ALREADY_BOUND':
        return 'Mã phòng mô hình này đã được gắn với một phòng khác trên tàu.'
      case 'MODEL_NOT_IN_STANDARD_CATALOG':
      case 'STANDARD_CATALOG_MODEL_REQUIRED':
        return 'Hệ thống yêu cầu chọn mô hình tàu thuộc danh mục chuẩn đã được phê duyệt.'
      case 'MODEL_NOT_STANDARD_ELIGIBLE':
        return 'Phiên bản mô hình tàu chưa đủ điều kiện áp dụng chuẩn.'
      case 'PROFILES_REQUIRED':
        return 'Phiên bản mô hình cần cấu hình đầy đủ danh sách hồ sơ phòng trước khi phê duyệt.'
      case 'INVALID_OCCUPANCY_BOUNDS':
      case 'OCCUPANCY_MISMATCH_WITH_CABIN_TYPE':
        return 'Giới hạn số khách của phòng không khớp với cấu hình hạng phòng.'
      case 'CAPACITY_EXCEEDS_STANDARD_MODEL':
      case 'PROFILE_CHANGE_VIOLATES_SHIP_CAPACITY':
        return 'Sức chứa khai thác vượt quá giới hạn thiết kế của mô hình tàu hoặc tổng sức chứa phòng đang hoạt động.'
      case 'CUTOVER_CONFIRMATION_REQUIRED':
        return 'Cần xác nhận rõ phương án chuyển đổi mô hình tàu trước khi áp dụng.'
      case 'CUTOVER_PLAN_HASH_MISMATCH':
        return 'Phương án chuyển đổi mô hình đã thay đổi sau bước chạy thử. Vui lòng chạy thử lại để đối chiếu.'
      case 'ALTERNATIVE_CABIN_TYPE_CAPACITY_MISMATCH':
        return 'Hạng phòng thay thế có sức chứa không tương thích với phương án chuyển đổi.'
      // BE-H03 / BE-H04: Commercial Catalog & Supplier Content
      case 'TEAM_CODE_ALREADY_EXISTS':
        return 'Mã gói đội nhân sự này đã tồn tại. Vui lòng đổi sang mã gói đội mới.'
      case 'CONTRACT_NOT_PROPOSABLE':
        return 'Hợp đồng hiện không ở trạng thái cho phép gửi đề xuất mới.'
      case 'CONTRACT_EXPIRED':
        return 'Hợp đồng áp dụng đã hết hạn hiệu lực.'
      case 'RATE_OUTSIDE_CONTRACT_WINDOW':
        return 'Khoảng hiệu lực của đơn giá nằm ngoài thời hạn hợp đồng.'
      case 'OFFERING_RETIRED':
        return 'Dịch vụ hoặc hoạt động này đã ngừng áp dụng.'
      case 'OFFERING_NOT_DRAFT':
        return 'Thao tác này chỉ áp dụng cho dịch vụ ở trạng thái Bản nháp.'
      case 'MENU_NOT_DRAFT':
        return 'Thao tác này chỉ áp dụng cho thực đơn ở trạng thái Bản nháp.'
      case 'MENU_EFFECTIVE_WINDOW_NOT_CURRENT':
        return todayVi
          ? `Kỳ hiệu lực của thực đơn phải bao gồm ngày làm việc hiện tại của máy chủ (${todayVi}).`
          : 'Kỳ hiệu lực của thực đơn phải bao gồm ngày làm việc hiện tại của máy chủ.'
      case 'DUPLICATE_MENU_PRODUCT':
        return 'Danh sách món trong thực đơn có sản phẩm bị trùng lặp.'
      case 'REVISION_CONFLICT':
        return 'Dữ liệu đã thay đổi ở phiên làm việc khác. Vui lòng tải lại dữ liệu mới nhất trước khi thử lại.'
      case 'INVALID_REVISION':
        return 'Thông tin phiên bản đồng bộ không hợp lệ. Vui lòng tải lại trang.'
      case 'INVALID_STATE_TRANSITION':
        return 'Trạng thái hiện tại không cho phép thực hiện thao tác chuyển trạng thái này.'
      // PR #150 (BE-W2-02, BE-W2-09, BE-PLAN-01..06) & Offline Sync
      case 'SALE_WINDOW_CLOSED':
        return 'Cửa sổ mở bán đã đóng hoặc chuyến đã quá thời điểm khởi hành nên không thể bật mở bán.'
      case 'RESOLUTION_NOTE_REQUIRED':
        return 'Vui lòng nhập ghi chú xử lý đối soát.'
      case 'RESOLUTION_NOTE_TOO_LONG':
        return 'Ghi chú xử lý đối soát không được vượt quá 2.000 ký tự.'
      case 'REFUND_CONFIRMATION_REQUIRED':
        return 'Hồ sơ đối soát này yêu cầu xác nhận hoàn tiền hoặc nhập mã tham chiếu hoàn tiền trước khi chốt.'
      case 'RECONCILIATION_ALREADY_RESOLVED':
        return 'Hồ sơ đối soát này đã được xử lý và chốt trước đó.'
      case 'ONBOARD_PLACEMENT_INVALID':
        return 'Vị trí bố trí dịch vụ trên tàu không còn hoạt động hoặc không thuộc tàu hiện tại.'
      case 'ONBOARD_PLACEMENT_REQUIRED':
        return 'Dịch vụ trên tàu cần được gắn với vị trí bố trí đang hoạt động trước khi trình duyệt.'
      case 'OFFERING_WINDOWS_REQUIRED':
        return 'Dịch vụ theo khung giờ cố định cần ít nhất một khung phục vụ hợp lệ trên lịch trình chuyến.'
      case 'PACKAGE_CAPACITY_INSUFFICIENT':
        return 'Sức chứa dịch vụ trong gói nhỏ hơn sức chứa tối thiểu của hạng phòng trên chuyến.'
      case 'LEGACY_V34_UNRECOVERABLE_PAYLOAD':
        return 'Bản ghi ngoại tuyến phiên bản cũ không đủ dữ liệu để xử lý lại tự động; chỉ có thể từ chối và đóng.'
      case 'FINALIZED_SETTLEMENT_EXISTS':
        return 'Chuyến đã có phiếu quyết toán ở trạng thái Đã chốt nên không thể xử lý lại bản ghi ngoại tuyến làm thay đổi số liệu.'
      case 'SYNC_ALREADY_CLOSED':
        return 'Kỳ đồng bộ ngoại tuyến của chuyến này đã được đóng trước đó.'
      case 'EXPECTED_SOURCES_EXIST':
        return 'Chuyến vẫn còn thiết bị hoặc nguồn dữ liệu dự kiến đồng bộ; không thể xác nhận đóng theo chế độ không phát sinh nguồn.'
      case 'ZERO_SOURCES_NOT_CONFIRMED':
        return 'Chưa có thiết bị đồng bộ nào cho chuyến này — vui lòng xác nhận rõ chuyến không phát sinh nguồn đồng bộ trước khi đóng.'
      case 'MISSING_SYNC_STATE':
        return 'Chưa có bản ghi trạng thái đồng bộ ngoại tuyến cho chuyến này. Vui lòng tải lại dữ liệu.'
      // PR #156 (36cb6d51): BUG-BE-01, BUG-BE-02, BUG-BE-05, BE-OPT-04 structured error codes
      case 'INVALID_ITINERARY_SNAPSHOT':
        return 'Cấu trúc bản chụp lịch trình của khung chuyến không đúng định dạng danh sách hợp lệ.'
      case 'TEMPLATE_CODE_EXISTS':
        return 'Mã khung chuyến này đã tồn tại trong hệ thống. Vui lòng chọn mã khung khác.'
      case 'EXTERNAL_EVENT_ID_REQUIRED':
        return 'Vui lòng nhập mã sự kiện định danh từ cơ quan khí tượng.'
      case 'ISSUER_REQUIRED':
        return 'Vui lòng nhập tên cơ quan phát hành bản tin thời tiết.'
      case 'HAZARD_TYPE_REQUIRED':
        return 'Vui lòng chọn loại hình thái thời tiết nguy hiểm.'
      case 'OFFICIAL_SEVERITY_REQUIRED':
        return 'Vui lòng chọn mức cảnh báo chính thức của bản tin.'
      case 'TITLE_REQUIRED':
        return 'Vui lòng nhập tiêu đề bản tin thời tiết.'
      case 'EFFECTIVE_FROM_REQUIRED':
        return 'Vui lòng chọn thời điểm bản tin bắt đầu có hiệu lực.'
      case 'EXPIRES_AT_REQUIRED':
        return 'Vui lòng chọn thời điểm bản tin hết hiệu lực.'
      case 'INVALID_BULLETIN_WINDOW':
        return 'Thời điểm hết hiệu lực phải lớn hơn thời điểm bắt đầu hiệu lực của bản tin.'
      case 'INVALID_PORT_STATUS':
        return 'Trạng thái lọc danh mục cảng không hợp lệ (chỉ hỗ trợ Đang hoạt động hoặc Ngừng sử dụng).'
      case 'INVALID_SUPPLIER_KIND':
        return 'Nhóm đối tác cung ứng không hợp lệ.'
      case 'INVALID_SUPPLIER_STATUS':
        return 'Trạng thái lọc đối tác cung ứng không hợp lệ.'
      // PR #157-158 (839592bf): BE-G3-01 & BE-G4-12 structured 409 error codes
      case 'CONTRACT_SIGNATURE_REQUIRED':
        return 'Hợp đồng cần có ngày ký hợp lệ trước khi gửi phê duyệt.'
      case 'CONTRACT_TERMS_LOCKED':
        return 'Điều khoản của hợp đồng đã gửi duyệt hoặc đang được tham chiếu nên không thể thay đổi.'
      case 'SUPPLIER_CAPABILITY_IN_USE':
        return 'Không thể gỡ năng lực cung ứng vì đối tác đang có dịch vụ hoặc đội nhân sự sử dụng năng lực này.'
      case 'RATE_INELIGIBLE_OR_OVERLAPPING':
        return 'Đơn giá không đủ điều kiện áp dụng hoặc trùng khoảng thời gian hiệu lực với một đơn giá đã phê duyệt khác.'
      case 'SUPPLIER_HAS_ACTIVE_RESOURCES':
        return 'Không thể ngừng đối tác khi vẫn còn hợp đồng, dịch vụ, thực đơn hoặc đội nhân sự đang hoạt động. Vui lòng ngừng các tài nguyên liên quan trước.'
      case 'MENU_DATES_REQUIRE_APPROVED_RATE':
        return 'Kỳ hiệu lực của thực đơn phải nằm trong thời hạn biểu giá đã phê duyệt hiện hành cùng dịch vụ và sản phẩm đang hoạt động.'
      case 'MAX_PASSENGERS_EXCEEDS_CAPACITY':
        return typeof meta?.maxAllowed === 'number' && Number.isSafeInteger(meta.maxAllowed) && meta.maxAllowed > 0
          ? `Sức chứa hành khách tối đa vượt giới hạn khai thác hiện có của tàu và phòng (tối đa ${meta.maxAllowed} khách).`
          : 'Sức chứa hành khách tối đa vượt giới hạn khai thác hiện có của tàu và danh sách phòng.'
      // PR #160 (a49845eb): UI-V1 BE business hardening (BE-01..BE-04, V50)
      case 'TEAM_SUPPLIER_INELIGIBLE':
        return 'Chỉ đối tác cung ứng đội nhân sự (thuyền viên hoặc buồng phòng) đang hoạt động mới được tạo hoặc phê duyệt gói đội nhân sự.'
      case 'TEAM_CAPABILITY_REQUIRED':
        return 'Đối tác chưa được cấp năng lực phù hợp cho loại đội nhân sự này.'
      case 'SUPPLIER_NOT_ACTIVE':
        return 'Hồ sơ đối tác phải ở trạng thái Đang hoạt động để thực hiện thao tác này.'
      case 'CONTRACT_NOT_ACTIVE':
        return 'Chỉ có thể thiết lập hoặc chỉnh sửa đơn giá trực tiếp trên hợp đồng đang hiệu lực.'
      case 'OFFERING_NOT_ACTIVE':
        return 'Dịch vụ hoặc hoạt động phải ở trạng thái Đang hoạt động trước khi thiết lập đơn giá.'
      case 'SUPPLIER_CAPABILITY_REQUIRED':
        return 'Đơn vị chưa được cấp năng lực phù hợp cho dịch vụ hoặc hoạt động này.'
      case 'RATE_DATE_OVERLAP':
        return 'Khoảng ngày hiệu lực đơn giá bị trùng với một đơn giá đang áp dụng khác của cùng dịch vụ.'
      case 'RATE_EDIT_CONFLICT':
        return 'Không thể cập nhật đơn giá này: đơn giá đã bị thay thế trước đó, ngày bắt đầu mới sớm hơn ngày mai (giờ Việt Nam), ngày kết thúc tạo khoảng trống phủ lịch, hoặc đang có chuyến/đơn đặt chỗ cam kết trên khoảng bị cắt.'
      case 'CODE_GENERATION_COLLISION':
        return 'Hệ thống chưa thể cấp mã tự động lúc này. Vui lòng thử lưu lại.'
      // PR #162 (5f91565f): BE-SETTLE-01 V52 settlement due date
      case 'SETTLEMENT_DUE_DATE_REQUIRED':
        return 'Vui lòng chọn ngày đến hạn thanh toán trước khi chốt phiếu quyết toán có giá trị phải trả dương.'
      case 'SETTLEMENT_DUE_DATE_INVALID':
        return 'Ngày đến hạn thanh toán không hợp lệ (phải là ngày hợp lệ không trước hôm nay theo giờ Việt Nam, và để trống với phiếu 0\u00A0₫).'
      // PR #163 (9cedd7e7): OPS & Staff actual stop event sequence rules
      case 'ACTUAL_ARRIVAL_REQUIRED':
        return 'Cần ghi nhận mốc đến cảng thực tế trước khi ghi nhận các sự kiện tiếp theo tại điểm dừng này.'
      case 'ACTUAL_DISEMBARK_REQUIRED':
        return 'Cần ghi nhận mốc hành khách xuống bờ trước khi ghi nhận mốc trở lại tàu.'
      case 'ACTUAL_RETURN_TO_SHIP_REQUIRED':
        return 'Hành khách đã xuống bờ — cần ghi nhận mốc trở lại tàu trước khi ghi nhận rời cảng.'
      case 'FINAL_PORT_DEPARTURE_NOT_ALLOWED':
        return 'Điểm dừng cuối hải trình chỉ ghi nhận mốc đến cảng, không ghi nhận mốc rời cảng.'
      default:
        break
    }
  }
  if (context === 'login' && status === 401) {
    return 'Tên đăng nhập hoặc mật khẩu không đúng, hoặc tài khoản chưa được kích hoạt.'
  }
  if (context === 'login' && status === 429) {
    return 'Bạn đã đăng nhập sai quá nhiều lần. Tài khoản tạm khóa đăng nhập trong ít phút, vui lòng thử lại sau.'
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
    return 'Vai trò hiện tại không có quyền tra cứu danh sách nhân viên cho vai trò mục tiêu này.'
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
  if (status === 429) return 'Bạn đang gửi quá nhiều yêu cầu trong thời gian ngắn. Vui lòng chờ một lát rồi thử lại.'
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
  let field: string | undefined
  let serverToday: string | undefined
  let maxAllowed: number | undefined
  let correlationId: string | undefined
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
        if (typeof parsed.field === 'string' && parsed.field.trim()) {
          field = parsed.field.trim()
        }
        if (typeof parsed.serverToday === 'string' && parsed.serverToday.trim()) {
          serverToday = parsed.serverToday.trim()
        }
        if (typeof parsed.maxAllowed === 'number' && Number.isSafeInteger(parsed.maxAllowed) && parsed.maxAllowed > 0) {
          maxAllowed = parsed.maxAllowed
        }
        if (typeof parsed.correlationId === 'string' && parsed.correlationId.trim()) {
          correlationId = parsed.correlationId.trim()
        }
        issues = extractSafeIssues(parsed.issues)
        blockers = extractSafeBlockers(parsed.blockers)
      }
    } catch {
      // Ignore malformed error body; never echo raw HTML/SQL text to UI.
    }
  }

  return new CleanCoreApiError({
    message: mapCleanCoreHttpMessage(status, context, code, { field, serverToday, maxAllowed }),
    status,
    kind: 'http',
    code,
    field,
    serverToday,
    maxAllowed,
    correlationId,
    issues,
    blockers,
    retryableRead: status === 503 || status >= 500,
  })
}
