import {businessCopy,type BusinessCopyKey} from '@/shared/i18n/business-copy'

// Explicit domain mapping. Legacy itinerary approval means whole Plan approval in v4.
const keys:Readonly<Record<string,BusinessCopyKey>>={
 NO_SHIP_ASSIGNED:'cruise.readiness.NO_SHIP_ASSIGNED',
 SHIP_NOT_ACTIVE:'cruise.readiness.SHIP_NOT_ACTIVE',
 SHIP_NOT_CONFIGURED:'cruise.readiness.SHIP_NOT_CONFIGURED',
 SHIP_SCHEDULE_CONFLICT:'cruise.readiness.SHIP_SCHEDULE_CONFLICT',
 INVALID_SCHEDULE:'cruise.readiness.INVALID_SCHEDULE',
 PORTS_NOT_ACTIVE:'cruise.readiness.PORTS_NOT_ACTIVE',
 ITINERARY_MISSING:'cruise.readiness.ITINERARY_MISSING',
 ITINERARY_NOT_APPROVED:'cruise.readiness.PLAN_APPROVAL_REQUIRED',
 PLAN_APPROVAL_REQUIRED:'cruise.readiness.PLAN_APPROVAL_REQUIRED',
 MISSING_CAPTAIN:'cruise.readiness.MISSING_CAPTAIN',
 STAFF_SCHEDULE_CONFLICT:'cruise.readiness.STAFF_SCHEDULE_CONFLICT',
 NO_EFFECTIVE_REGULATIONS:'cruise.readiness.NO_EFFECTIVE_REGULATIONS',
 DEPENDENCY_TIMEOUT:'cruise.readiness.DEPENDENCY_TIMEOUT',
 NO_ACTIVE_PACKAGES:'cruise.readiness.NO_ACTIVE_PACKAGES',
 PREPARATION_SECTION_UNCONFIRMED:'cruise.readiness.PREPARATION_SECTION_UNCONFIRMED',
}

const explicitMessages:Readonly<Record<string,string>>={
 ECONOMICS_FORECAST_INVALID:'Dự báo kinh tế của chuyến chưa hợp lệ hoặc còn thiếu dữ liệu đầu vào. Cần rà soát lại cơ cấu phòng, gói dịch vụ và giả định kinh tế.',
 PREPARATION_BUDGET_REQUIRED:'Lưu ngân sách vận hành hợp lệ trước khi gửi hồ sơ.',
 SHORE_EXCURSION_FINAL_PORT_WINDOW_TOO_SHORT:'Không đủ 2 giờ trước khi trả khách để tổ chức tour trên bờ.',
 NO_ELIGIBLE_CRUISE_PACKAGE:'Chưa có gói du thuyền đủ điều kiện mở bán.',
 ELIGIBLE_FARE_OFFER_REQUIRED:'Chưa có gói du thuyền đủ điều kiện mở bán cho chuyến.',
 CRUISE_PACKAGE_SELECTION_INELIGIBLE:'Gói du thuyền đã chọn chưa đủ điều kiện mở bán.',
 CRUISE_NOT_READY:'Chuyến khởi hành chưa được xác nhận sẵn sàng mở bán tại Bước 2.',
 READY_CONFIRMATION_REQUIRED:'Cần hoàn tất xác nhận sẵn sàng mở bán tại Bước 2 trước khi mở bán.',
 SALE_TERMS_APPROVAL_REQUIRED:'Chính sách giá và thuế/phí chưa được phê duyệt.',
 SALE_WINDOW_NOT_ACTIVE:'Thời gian mở nhận đặt chỗ chưa đến hoặc đã kết thúc.',
 BOOKING_WINDOW_CLOSED:'Thời gian nhận đặt chỗ đã đóng theo kế hoạch.',
 BOOKING_WINDOW_NOT_OPEN:'Chưa đến thời gian mở nhận đặt chỗ theo kế hoạch.',
 TAX_CATALOG_POLICY_MISSING:'Chưa có mức thuế có hiệu lực trong danh mục cho hồ sơ này.',
 PORT_PASSENGER_FEE_MISSING:'Chưa có phí hành khách phù hợp với lượt ghé cảng.',
 PORT_PASSENGER_FEE_AMBIGUOUS:'Có nhiều mức phí hành khách cùng khớp lượt ghé cảng.',
 PORT_FEE_CURRENCY_UNSUPPORTED:'Tiền tệ của khoản phí không phù hợp với hồ sơ.',
 INTERNAL_PORT_FEE_TAX_POLICY_MISSING:'Chưa có căn cứ thuế cho khoản phí nội bộ.',
 PORT_FEE_VAT_UNSUPPORTED:'Cấu hình VAT của khoản phí chưa phù hợp với hồ sơ.',
 SALE_TAX_APPROVAL_REQUIRED:'Thuế trong hồ sơ chưa được phê duyệt.',
 SALE_PORT_FEE_APPROVAL_REQUIRED:'Phí cảng trong hồ sơ chưa được phê duyệt.',
 PREPARATION_CONFIRMATION_REQUIRED:'Cần Quản lý vận hành xác nhận đủ 4 nhóm hồ sơ chuẩn bị trước xuất bến.',
 PREPARATION_SECTIONS_NOT_CONFIRMED:'Còn nhóm hồ sơ chuẩn bị chưa được Quản lý vận hành xác nhận.',
 GUIDANCE_PUBLICATION_REQUIRED:'Chưa công bố buổi hướng dẫn an toàn trước chuyến.',
 GUIDANCE_SESSION_NOT_PUBLISHED:'Chưa công bố buổi hướng dẫn an toàn trước chuyến.',
 STAFFING_NOT_APPROVED:'Phương án tàu và nhân sự chưa được Quản lý vận hành phê duyệt.',
 STAFFING_PLAN_NOT_APPROVED:'Phương án tàu và nhân sự chưa được Quản lý vận hành phê duyệt.',
 MANIFEST_NOT_LOCKED:'Danh sách hành khách chưa được khóa trước giờ xuất bến.',
 DISEMBARKATION_PLAN_REQUIRED:'Chưa thiết lập khung giờ trả khách tại cảng cuối.',
 OPERATIONAL_ISSUES_OPEN:'Còn sự cố vận hành đang mở cần xử lý trước khi xuất bến.',
 UNRESOLVED_OPERATIONAL_ISSUES:'Còn sự cố vận hành chưa được xử lý.',
 DEPARTURE_WINDOW_NOT_OPEN:'Chưa đến khung giờ cho phép xác nhận xuất bến (trong vòng 2 giờ trước khởi hành).',
}

const rawSectionReplacements: ReadonlyArray<[RegExp, string]> = [
 [/\bTECHNICAL_NAUTICAL\b/g, 'Kỹ thuật & hàng hải'],
[/\bHOTEL_CABIN\b/g, 'Cabin phục vụ khách'],
 [/\bSAFETY_CREW\b/g, 'An toàn & thủy thủ đoàn'],
 [/\bENTERTAINMENT_SHORE\b/g, 'Giải trí & tour bờ'],
 [/\bNOT_STARTED\b/g, 'Chưa bắt đầu'],
 [/\bIN_PROGRESS\b/g, 'Đang chuẩn bị'],
 [/\bSUBMITTED\b/g, 'Đã gửi chờ xác nhận'],
 [/\bCONFIRMED\b/g, 'Đã xác nhận'],
 [/\bRETURNED\b/g, 'Đã trả bổ sung'],
]

export function localizeReadinessText(text: string): string {
 let next = text.trim()
 for (const [pattern, replacement] of rawSectionReplacements) {
  next = next.replace(pattern, replacement)
 }
 return next
}

export function readinessMessage(code:string|null|undefined,message?:string|null):string {
 if(code==='GUIDANCE_ATTENDANCE_REQUIRED')return message?.trim()?localizeReadinessText(message):'Còn hành khách chưa hoàn thành hướng dẫn an toàn. Đối chiếu điểm danh và hoàn tất buổi hướng dẫn trước xuất bến.'
 if(code==='MISSING_ONBOARD_STAFF'||code==='ONBOARD_STAFF_REQUIRED')return 'Chưa phân công nhân viên trên tàu cho chuyến khởi hành.'
 if(code&&explicitMessages[code])return explicitMessages[code]
 if(code&&keys[code])return businessCopy(keys[code])
 if(message&&message.trim()&&!message.includes('Exception')&&!message.includes('Error:'))return localizeReadinessText(message)
 return businessCopy('cruise.readiness.unknown')
}

// Reviewed against CruiseService readiness details. Never derive UI actions from API URLs.
const actions:Readonly<Record<string,string>>={
 ECONOMICS_FORECAST_INVALID:'Mở Phương án kinh tế để rà soát và cập nhật giả định dự báo kinh tế.',
 NO_SHIP_ASSIGNED:'Phân công tàu cho chuyến khởi hành.',
 SHIP_NOT_ACTIVE:'Đối chiếu trạng thái tàu hoặc chọn tàu khác đủ điều kiện.',
 SHIP_NOT_CONFIGURED:'Hoàn thiện cấu hình boong và cabin của tàu.',
 SHIP_SCHEDULE_CONFLICT:'Đối chiếu lịch tàu và điều chỉnh phân công.',
 INVALID_SCHEDULE:'Đối chiếu thời gian khởi hành và kết thúc.',
 PORTS_NOT_ACTIVE:'Đối chiếu trạng thái hoạt động của cảng.',
 ITINERARY_MISSING:'Hoàn thiện lịch trình của chuyến khởi hành.',
 PLAN_APPROVAL_REQUIRED:'Gửi và xét duyệt kế hoạch khởi hành theo quyền được cấp.',
 MISSING_ONBOARD_STAFF:'Phân công nhân viên trên tàu cho chuyến khởi hành.',
 STAFF_SCHEDULE_CONFLICT:'Đối chiếu lịch phân công và chọn nhân sự phù hợp.',
 NO_EFFECTIVE_REGULATIONS:'Đối chiếu các quy định vận hành được gán cho chuyến.',
 DEPENDENCY_TIMEOUT:'Kiểm tra lại điều kiện sau khi kết nối được khôi phục.',
 CRUISE_PACKAGE_SELECTION_INELIGIBLE:'Đối chiếu các gói du thuyền đã chọn và điều kiện còn thiếu của từng gói.',
 ELIGIBLE_FARE_OFFER_REQUIRED:'Hoàn thiện gói du thuyền đủ điều kiện bán của chuyến.',
 PREPARATION_SECTION_UNCONFIRMED:'Hoàn thiện và xác nhận phần hồ sơ chuẩn bị còn thiếu.',
 CRUISE_NOT_READY:'Hoàn tất Bước 2: Xác nhận sẵn sàng mở bán trước khi mở bán vé.',
 READY_CONFIRMATION_REQUIRED:'Kế hoạch và giá chưa được Quản lý vận hành xác nhận sẵn sàng mở bán tại Bước 2.',
 SALE_WINDOW_NOT_ACTIVE:'Đối chiếu thời gian mở và đóng nhận đặt chỗ trong kế hoạch.',
}
export const readinessAction=(code:string|null|undefined)=>code?actions[code]??null:null
