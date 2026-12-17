# Product context — CASMS / OceVie

Version 3.0 (P03 V28) · 16/12/2026 ICT. Đọc trước mọi slice. Quyết định cụ thể xem [DECISION_LOG](DECISION_LOG.md), quy tắc xem [BUSINESS_RULES](BUSINESS_RULES.md). Chỉ cập nhật delta, không dùng số lượng báo cáo/API làm mục tiêu.

## 1. Nguồn sự thật & mức xác nhận

- **APPROVED**: có lựa chọn/ủy quyền rõ từ PO; áp dụng đúng phạm vi. **DOC_BASELINE**: định hướng ghi trong tài liệu người dùng cung cấp, chưa đủ chứng cứ signoff riêng từng rule. **PROPOSED**: thiết kế/giải pháp để cân nhắc. **OPEN**: thiếu quyết định/căn cứ. **AS-IS**: hành vi source/runtime tại SHA xác định; không đồng nghĩa TO-BE. **CONFLICT**: khác biệt cần giải quyết, không tự suy ra bên nào đã thắng. **DEPRECATED**: hướng loại khỏi flow mới, không có nghĩa được xóa source cũ ngay. QA tách STATIC, BE_REPORTED, FE_REPORTED, FIXTURE, LIVE, NOT_RUN, BLOCKED.
- Ưu tiên theo loại: PO-approved business intent → tài liệu mục tiêu → proposal. Source BE main `be01a/` là chuẩn thực thi, FE runtime là bằng chứng consumer. Không dùng code để tự sửa quyết định. AGENTS/OceVie là chuẩn kỹ thuật & UI; không bypass auth, lifecycle, tiền, capacity. Nếu conflict, hiển thị đúng khả năng hiện có trong scope cho phép; không tung flow sai lên production.

| ID | Nguồn | Phạm vi sử dụng / giới hạn |
|---|---|---|
| S01 | Cuộc “Phân tích lại đồ án” | Nguồn nghiệp vụ ưu tiên cao nhất. ORIGINAL_RESEARCH_NOT_AVAILABLE: đã tìm lịch sử nhưng chưa có nguyên văn. Không tạo trích dẫn giả hoặc khẳng định tất cả feedback đã được khôi phục. |
| S02 | Cuộc “Thu hẹp phạm vi CASMS” 14/12/2026 và trao đổi tiếp theo | SR-DEC-01–09 có căn cứ trong context/handoff; 10–12 thiếu toàn văn. Chỉ nội dung được hỗ trợ mới ghi APPROVED. |
| S03 | [Project Master Instructions](sources/PROJECT_MASTER_INSTRUCTIONS.txt) | Bản gốc user cung cấp, §2–17 business, §18–22 BA/UX/engineering; mô hình flow/role và nhiều policy vẫn cần chốt. |
| S04 | [ITX Handoff](sources/CASMS_BE_Itinerary_Feasibility_Handoff.md) | Bản gốc đã gửi BE, §3–10 là yêu cầu/đề xuất/AC, audit V13 là historical; không dùng API đề xuất §6 thay source V28; CF-01/02 supersede old role/tour text. |
| S05 | [00R source register](sources/UPDATED_SOURCE_AND_DECISION_REGISTER.md) | Báo cáo derived, có bổ sung feedback và conflict SR-DEC-03; không phải transcript hay phê duyệt mới. Public 3D ghi nhận ở V17, kiểm lại contract hiện hành. |
| S06 | [01R final review](sources/CC_FE_01R_FINAL_REVIEW.md), [checkpoint](sources/CC_FE_01_CHECKPOINT_MANIFEST.md) | Evidence agent báo cáo về FE local, V17, 45 test; chưa kiểm source local/live độc lập. |
| S07 | [BE V28](https://github.com/ShiroSs00/CASMS_Backend/tree/256a230ae868dd1d86438cf1ba80a67532923623/be01a) | AS-IS source, migrations, tests, OpenAPI và RBAC-R2/CLEAN handoffs. Xem status để tra đường dẫn. |
| S08 | [FE main](https://github.com/ShiroSs00/CASMS_Frontend/tree/0f5b92512d4458d447935d99bf7fe38ca6097192) | AS-IS cũ. AGENTS, DESIGN, tokens, primitives, viewer và legacy routes; local integration chưa trên remote. |
| S09 | [Drive dự án](https://drive.google.com/drive/folders/1K9Jz96iexPKSHYw9dq1cfeAXz5Gf_2y0) | Report 1–5 chưa đối chiếu đầy đủ. Không dùng template/report cũ để ghi đè scope mới. |
| S10 | Các quyết định PO trong cuộc hiện tại | CC-FE-00R acceptance, Option B, branch/worktree; FE-only, no Mobile, BE read-only, preserve main/prod; cần hiệu quả, context dùng chung, không sửa code khi tạo pack. |

Feedback được báo cáo 00R ghi nhận (S05, **DERIVED, chưa xác nhận nguyên văn**): chọn du thuyền nội địa nhỏ, đơn giản hóa tour, tập trung combo/giảm dịch vụ, nhóm 4 thành viên, không cần phần cứng định vị thật/giả lập wearable. Không trích như lời giảng viên. S01/S09 còn thiếu; ghi rõ trước khi dùng làm căn cứ bảo vệ. Khi có bản gốc, đối chiếu quyết định, không thêm scope tự động.

## 2. Product problem & value

CASMS (Cruise Activity and Service Management System), OceVie, FA26SE084 – SEP490, FPT University. Mục tiêu không phải website bán vé hay tập hợp CRUD: kết nối chuẩn bị nguồn lực → xây kế hoạch khả thi → bán combo và phòng → cung cấp đúng quyền lợi → đối soát hiệu quả → giải phóng nguồn lực. S03 §3 mô tả phân khúc 50–100 hành khách, một định hướng quy mô chứ không phải hard limit. SR-DEC-01 chọn nội địa nhỏ; không tự mở rộng quốc tế.

Bốn giá trị: (1) quản lý nguồn cung dịch vụ/hoạt động có khả năng phục vụ; (2) lập kế hoạch, đánh giá tuyến, thời gian, tài nguyên và kinh tế trước mở bán; (3) bảo đảm hành khách được cung cấp đúng dịch vụ, điều phối hành trình; (4) đo kết quả tài chính/vận hành. Năm năng lực demonstrable vượt CRUD: itinerary feasibility, supplier/capacity coordination, economics, transactional booking + entitlement, operation/reconciliation. UI phải giúp người dùng quyết định và khôi phục lỗi, không chỉ nhập/xem bảng.

## 3. Scope boundaries

| In scope / định hướng | Không mở rộng |
|---|---|
| Tàu, deck, cabin, khu vực, 3D model revision, POS setup, lịch bảo trì/availability, readiness | Điều khiển tàu, hải đồ/dẫn đường tự động, quản lý bảo trì động cơ, chứng nhận SOLAS |
| Supplier, hợp đồng dài hạn, dịch vụ, menu, hai đội thuê ngoài cấp đội | ERP, kho nguyên liệu, payroll, hồ sơ/ca/chấm công nhân viên, nguồn lực cá nhân của supplier |
| Khung chuyến, chuyến cụ thể, tuyến đã xác nhận, ETA theo kế hoạch, tour eligibility, weather reference | Dự báo hàng hải tự xây, tính tuyến từ đường thẳng, quyết định an toàn tự động |
| Hai mẫu combo, ba hạng cabin tiêu biểu; booking nhiều phòng; full pre-trip transfer | Bán lẻ POS, voucher/điểm thưởng/ví, checkout tour độc lập ngoài gói, đặt cọc/trả góp/công nợ cuối chuyến |
| Điều phối khách/entitlement/service usage, attendance khách, actual itinerary, settlement | Quản lý nội bộ supplier, hệ thống kế toán tổng thể, tự hủy/refund/đổi lịch ngoài policy |

FE scope hiện tại chỉ WebAdmin/WebBooking. Mobile, BLE/wearable, phần cứng không được triển khai trong campaign web. Không gọi scan cuối là vị trí real-time. POS admin setup khác POS app/device; không làm app POS mới nếu chưa được giao. S03 §17 vẫn mở chi tiết IoT. Không tự bỏ insurance/tax/port fee cũ nếu chưa quyết định; port fee là chi phí chuyến theo S03.

## 4. Domain glossary (không trộn khái niệm)

Ship = tàu vật lý; Ship Model/Version = mô hình kỹ thuật bất biến theo revision; Deck/Area/Cabin = vị trí, khu vực, phòng; Cabin Type = hạng phòng, Cruise Cabin = inventory snapshot theo chuyến. Cruise Template = khung tái sử dụng; Itinerary = stop/leg/window; Cruise = chuyến có tàu và ngày giờ cụ thể. Port ≠ Destination ≠ Waypoint/Anchorage; Stop = lần ghé cụ thể; Route Leg = chặng tàu, không phải đường đi tour khách. Offering = nội dung cung ứng; SERVICE/ACTIVITY và ONBOARD/ONSHORE là các chiều khác nhau; Placement = nơi cung cấp; Window = thời gian/năng lực thực hiện; Menu/Product ≠ giá bán lẻ. Contract/Rate = điều khoản hiệu lực; Crew Package = đội thuê ngoài, không phải package hành khách. Service Package = combo; Booking = giao dịch đặt chỗ; Passenger = người đi; Entitlement = quyền sử dụng; Usage = tiêu thụ; Payment Evidence ≠ QR; Settlement = đối soát nhà cung cấp, không phải khách trả thêm.

## 5. Main flow — khung truy vết (không chốt thêm lifecycle)

Dùng 5 nhãn MF để liên kết với báo cáo đồ án đang có, S03 §15 gộp thực hiện và tổng kết thành MF4. Việc tách MF4/5 ở đây là **PROPOSED tổ chức triển khai**, không tự đổi tên official report.

| Flow | User outcome | Handoff |
|---|---|---|
| MF1 Chuẩn bị nguồn lực | Tàu/model/cabin/area/POS, cảng, supplier, hợp đồng, rate, đội, menu hợp lệ | Resource catalogue khả dụng, version và eligibility |
| MF2 Lập kế hoạch & mở bán | Chọn khung/tàu, route/ETA/stop, đội, ASM, offering/window, package/giá phòng, chi phí, readiness, submit/approve, sale | Hồ sơ duyệt, snapshot, public transaction readiness |
| MF3 Booking & chuẩn bị | Chọn chuyến/1 combo/multi-room, quote/hold, full transfer, confirmed booking, quyền lợi; kiểm tra tàu trước khởi hành song song | Booking confirmed và departure readiness là hai trạng thái riêng |
| MF4 Thực hiện | Check-in, QR, service usage, tour out/return, actual itinerary, sự cố, offline nếu được cấp quyền | Usage, attendance, chi phí thực tế, handoff |
| MF5 Tổng kết | Xác minh chi phí, supplier settlement, hiệu quả chuyến, đóng và kiểm tra nguồn lực | Audit, không xóa lịch sử/giá snapshot; chính sách release cần xác nhận |

## 6. Actor / role

CF-01 APPROVED (16/12/2026): 9 role RBAC-R2; CM lập kế hoạch, assigned CM/ASM commercial write, OPS phê duyệt và sale; Admin IAM/model; Ship Manager quản lý tàu; Finance hợp đồng/rate/settlement; STAFF_MANAGER vận hành; supplier tenant; passenger own. Role + assignment + lifecycle + server guard, không alias role cũ.

## 7. Research & documentation discipline

Không bịa persona, survey, phỏng vấn, citation, luật hàng hải hoặc test. Có thể dùng JTBD giả thuyết và synthetic demo ghi rõ. Đồ án cần trace Requirement → BR → UI → API/DB → Test/Evidence. Không cập nhật toàn bộ report mỗi slice; ghi delta, trước defense mới đồng bộ. Source S01/S09 bổ sung khi có; không chặn các slice độc lập vì thiếu nguyên văn.


## V28 product delta
CF-02/03/04/09 and ITX-OQ04 approved by PO 16/12/2026. Mandatory template; tour in package; room/voyage + package/pax; commission within gross; actual supply interval coverage. See DECISION_LOG and P03_PRODUCT_SPEC. P03 implementation authorized, P04 deferred. Original research transcript and reports remain unverified.

## V37 consolidated delta & P04 handoff (17/12/2026)
- **Backend frozen contract:** V37 (`a6f32909b6bac41b871ee5eeba02f92242176367`, 292 runtime HTTP operations). P01–P03 merged to FE `main` (`b9b26785`, PR #141, PO UX accepted) and synchronized with V37 delta on branch `feat/p01-p03-v37-alignment` (source & fixture verified; `LIVE_INTEGRATION_PENDING`).
- **P04 handoff (documentation only — not implemented):** BE V32–V34 added public package benefits, public available cabins, public cruise/ship projections, phone registration, passenger activation/recovery, provisioning status, and protected passenger trip/ship-map assets. Remaining P04 open items: public 3D pre-booking unverified, refund/payout policy (`CF-05`) OPEN, SMTP/SMS provider configuration pending, capacity vs actual offering windows and idempotency fingerprint passenger/contact fields to be reconciled in P04 analysis.
