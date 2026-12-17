# Decision log — CASMS

**Quy tắc:** Không thay đổi APPROVED bằng cách suy từ commit/merge. Mỗi quyết định mới ghi ID, trạng thái, nội dung, người duyệt, ngày, căn cứ, affected slices và supersedes nếu có. ID mới dưới đây là ID điều phối đề xuất, không phải BR/ADR chính thức SEP490. Chỉ PO/nhóm có thẩm quyền chốt. Giữ lịch sử, không xóa conflict sau khi sửa UI.

## 1. Quyết định scope (S02/S03/S04/S05)

| ID | Status | Nội dung có căn cứ | Giới hạn |
|---|---|---|---|
| SR-DEC-01 | APPROVED | Du thuyền nghỉ dưỡng nội địa quy mô nhỏ | 50–100 pax là DOC_BASELINE, không hard-code |
| SR-DEC-02 | APPROVED | Dữ liệu tuyến đã xác nhận | Ai xác nhận, buffer, phạm vi điểm dừng còn OPEN |
| SR-DEC-03 | PARTIALLY SUPERSEDED by CF-02, PO 16/12/2026 | Supplier tổ chức tour, CASMS điều phối. Phần đối tác trực tiếp bán được thay thế: tour thương mại có thể thuộc gói do CASMS bán và thanh toán. | Không mở checkout tour riêng; xem CF-02. |
| SR-DEC-04 | APPROVED | Hai mẫu gói nghỉ dưỡng tiêu biểu | Không tự giới hạn DB tối đa 2, tên/nội dung phải theo nguồn |
| SR-DEC-05 | APPROVED | Ba hạng phòng tiêu biểu | Không tự giới hạn DB tối đa 3, tên/giá không tự đặt |
| SR-DEC-06 | OPEN | Chính sách khách ở chung cabin | Không ghép khách lạ; phạm vi cùng booking theo source, cần chốt ngoại lệ |
| SR-DEC-07 | OPEN | Nâng cấp/đổi gói | Không tự thêm upgrade, thu chênh lệch hoặc sửa snapshot |
| SR-DEC-08 | APPROVED | Đối tác chịu trách nhiệm nguồn lực cung cấp | Hai đội thuê ngoài cấp đội theo S03; không quản lý từng nhân viên supplier |
| SR-DEC-09 | APPROVED | Thời tiết tham chiếu và đánh giá theo thẩm quyền | Không SAFE/UNSAFE tự động; provider, tiêu chí và quyền quyết định chi tiết còn mở |
| SR-DEC-10 | APPROVED direction / OPEN exact scope | Hồi cứu cuộc Thu hẹp phạm vi ghi PO đồng ý; feedback giả lập wearable thay phần cứng | Thiếu nguyên văn; không xác nhận BLE, APK, zone-level chi tiết; web campaign không Mobile |
| SR-DEC-11 | APPROVED direction / OPEN exact scope | Hồi cứu cuộc Thu hẹp phạm vi ghi PO đồng ý; định hướng kiểm tra/giải phóng nguồn lực | Thiếu nguyên văn chính sách; không tự động giải phóng trái trạng thái/booking |
| SR-DEC-12 | OPEN | Kiến trúc tổng thể hệ thống | FE Option B đã duyệt riêng, không suy ra kiến trúc tổng thể đã chốt |

## 2. Các quyết định điều phối đã duyệt

| ID | Status | Nội dung | Căn cứ |
|---|---|---|---|
| ROLE-DEC | SUPERSEDED (by CF-01, 16/12/2026) | Lịch sử: OPS từng tiếp nhận chức năng Planner/Cruise Manager; đã được thay thế chính thức bởi CF-01 (chấp thuận 9 vai trò RBAC-R2 V25). | S04 §1.1/§10; giữ lịch sử, không xóa |
| FE-ARCH-01 | APPROVED | Option B: typed adapters, cô lập Clean Core, bảo toàn Legacy | PO chốt trong cuộc hiện tại |
| FE-GIT-01 | APPROVED | `feat/fe-clean-core`, `D:\_CASMS_WORKTREES\fe-clean-core` | PO chốt; kiểm local trước thao tác; không tạo worktree mới |
| FE-SCOPE-01 | APPROVED | FE-only WebAdmin/WebBooking; BE read-only, không Mobile, bảo toàn main/prod | Yêu cầu xuyên suốt |
| FE-UX-01 | APPROVED | OceVie bắt buộc, tái sử dụng primitives, không thư viện mới tự ý | AGENTS và project instructions |
| FE-AC-00R | APPROVED | Nghiệm thu CC-FE-00R, giữ lỗi matrix cần kiểm từng slice | PO chốt rõ |
| FE-AC-01R | REVIEW_ACCEPTED (reported) | Foundation fixture/static PASS, checkpoint ready, live blocked | S06 + review; chưa commit/push được xác minh, không cấp quyền Git từ đây |
| FE-DELIVERY-01 | PROPOSED | Gộp roadmap P01–P07, self-correction và risk-based testing, shared context | Phương thức đề xuất; user đã yêu cầu tạo context pack; chỉ triển khai slice được giao |

## 3. Business-to-code conflict / policy gates

| ID | Evidence AS-IS | TO-BE / câu hỏi | Owner / gate |
|---|---|---|---|
| CF-01 P0 Role ownership | **APPROVED / RESOLVED (PO, 16/12/2026):** Chấp thuận mô hình 9 vai trò và phân bổ trách nhiệm RBAC-R2 V25 của Backend, thay thế quyết định ROLE-DEC cũ. CRUISE_MANAGER lập kế hoạch, OPERATIONS_MANAGER phê duyệt/bàn giao/danh mục hạng phòng & cảng, ADMIN quản lý kỹ thuật mô hình & IAM, SHIP_MANAGER tự tạo & quản lý tàu được giao, ACTIVITY_SERVICE_MANAGER quản lý hồ sơ đối tác/hợp đồng nháp/bố trí dịch vụ/duyệt đội, FINANCE_OFFICER phê duyệt hợp đồng & đơn giá, STAFF_MANAGER vận hành chuyến được giao, SUPPLIER tự quản lý tenant, PASSENGER khách hàng. | Đã chốt bởi PO (16/12/2026). Không alias role cũ, không cấp quyền ngoài BE service guard. Đóng CF-01 không tự động đóng policy khác; xem các quyết định sau. | PO (APPROVED 16/12/2026). Mở khóa role scope; thực thi theo BE V28 guards và phạm vi slice được giao. |
| CF-02 P0 Tour commerce | V25+ COMMERCIAL ONSHORE có thể vào package, BE booking/entitlement/settlement. | APPROVED (PO 16/12/2026): tour có thể nằm trong gói, CASMS thu tiền gói, supplier tổ chức; supersedes phần direct-sale của SR-DEC-03. | RESOLVED; P03–P06. Không mở bán tour riêng. |
| CF-03 P0 Price unit | BE cabin room/voyage, package per pax/voyage. | APPROVED (PO 16/12/2026): giữ implementation BE. | RESOLVED; P03–P04. Không tự chốt sharing/upgrade. |
| CF-04 P0 Commission basis | BE per-offering per pax, HALF_UP VND, gross includes commission. | APPROVED (PO 16/12/2026): commission nằm trong giá, payable = gross − commission; settlement theo confirmed booking snapshot. | RESOLVED; P03–P06. Không tính theo POS usage. |
| CF-05 P0 Refund | `cancelBooking` chỉ PENDING_PAYMENT, confirmed trả 409; H05 late payment REFUND_REQUIRED | Chính sách hủy/hoàn chưa chốt. Không mô phỏng hoàn tiền hoặc tự confirmed. | PO+BE; P04/06 chỉ hiển thị canonical exceptions/handoff. |
| CF-06 P1 Public 3D | V17 internal GLB authenticated, passenger không có quyền; V25 FleetModels mở rộng internal roles; chưa có evidence public disclosure contract mới | Khách khám phá 3D chỉ nếu disclosure-gated contract rõ. | BE; P04 public catalogue không bị chặn; không public/bypass GLB. |
| CF-07 P0 Draft editing | V27/V28 offering/window/package/cost CRUD, template read, review history; **V37 (`a6f32909`) added** `PATCH /api/cruises/{id}` (title/scopeCountry/maxPassengers/saleOpenAt/saleCloseAt with `If-Match`), `ship-replacement/preview` + `ship-replacement`, `cabins/reconcile`, `DELETE cabin-prices/{id}` & `DELETE teams/{role}`, plus template `PATCH`/`retire`. General `DELETE` draft cruise remains absent. | PARTIAL RESOLUTION (RECONCILED V37) — FE implements all verified V37 draft mutation endpoints with mandatory `If-Match`. | Do not invent `DELETE /api/cruises/{id}`; missing draft delete does not block P03/P04. |
| CF-08 P0 Approved amendment | H04/HITX freeze snapshots; actual events BE06 khác planning | Sau duyệt/có booking đổi lịch, notification/refund/entitlement chưa chốt | PO+BE; keep freeze, no direct mutate, không tự reschedule. |
| CF-09 P1 Crew/terms dates | V27 coverageMode, V28 discovery/impact/window guard. | APPROVED (PO 16/12/2026): contract/rate bao phủ thời gian cung ứng đã lập; không bắt buộc mọi offering bao phủ cả chuyến. | RESOLVED source V28; FULL_VOYAGE continuous/crew; SCHEDULED_WINDOWS discrete; one rate/offering là AS-IS implementation. |
| CF-10 P1 Admin handoff | V22 OPERATIONAL_BLOCKER với blockers[]; V25 handoff qua OPS/CM theo loại | Admin không có quyền tự bàn giao mọi đối tượng; cần đúng actor nhận việc | P01/P02/P03; link/label có permission, không giả route/action. |
| CF-11 P1 IoT / Attendance | BE06 attendance, QR, offline; S03 không chấm công nhân viên | Phân biệt điểm danh khách với payroll/crew attendance; SR-DEC-10 exact chưa đủ | P05; đọc DTO; không Mobile/IoT hoặc hardware mới. |
| CF-12 P0 Cutover | BE main merged, CI success; CodeCommit manual, chưa live V25; FE01R fixture-only | Không dùng prod endpoint như Clean Core dev | Owner/BE/DevOps; P07 release gate. |
| CF-13 P1 Main flow naming | S03 §15 bốn flow (operation+summary), tài liệu dự án cũ năm MF | Chốt tên/numbering khi đồng bộ reports; P01–P07 là work packages không phải main flow mới | BA/PO; không block coding độc lập |

## 4. ITX policy questions (S04 §10; không tự chốt bằng default BE)

| ID | OPEN / conflict | Scope |
|---|---|---|
| ITX-OQ01 | Port/anchorage/waypoint nào được ghé, có tiếp cận bờ? | P03 |
| ITX-OQ02 | Người xác nhận duration/distance/buffer, thời lượng tối thiểu hay tham chiếu | P03 |
| ITX-OQ03 | Buffer sailing, disembark, all-aboard, tour; không cộng trùng | P03 |
| ITX-OQ04 | APPROVED (PO 16/12/2026): bắt buộc tạo chuyến từ khung; V28 templateId + explicit ACTIVE version, computedReturnAt. Quy ước ngày/đêm chi tiết không tự chốt thêm. | P03 |
| ITX-OQ05 | Duration tour gồm transfer chưa, supplier availability và capacity theo trip/window/session | P03/P05 |
| ITX-OQ06 | Commercial boundary RESOLVED by CF-02: ONSHORE commercial offering được đưa vào gói. Không triển khai checkout tour độc lập. | P03/P04 |
| ITX-OQ07 | Provider, horizon/freshness, ngưỡng ảnh hưởng, thẩm quyền review | P03/P05 |
| ITX-OQ08 | T-3 theo 72h hay 3 ngày lịch, checklist/escalation | P05; S03 yêu cầu trước 3 ngày nhưng chưa chốt semantics |
| ITX-OQ09 | Amendment sau duyệt, thông báo và refund | CF-08 |
| ITX-OQ10 | Biên sale close vs hold/payment; tour entitlement vs session | P04/P05; H05 expiry [created,expires) là AS-IS |

Ngoài ra: ONE_SHIP_PER_CRUISE là DOC_BASELINE/PROPOSED và BE hiện một ship; self-supplied commercial service OPEN; policy cabin sharing/upgrades OPEN; insurance/tax cũ chưa có signoff loại bỏ; cách close/release resources chưa đủ nguyên văn. Không dùng fixture hoặc tên enum để tự quyết.

## 5. Record template (chỉ thêm khi có quyết định mới)

`ID | APPROVED/PROPOSED/OPEN/CONFLICT | nội dung | PO/owner | YYYY-MM-DD | nguồn (message/file/line) | supersedes | affected slices | acceptance delta`

Nếu chỉ thay đổi implementation, cập nhật IMPLEMENTATION_STATUS, không tạo ADR giả. Nếu một conflict được giải quyết, ghi bằng chứng PO và source revision, không xóa lịch sử.

## V2 screen contract gates (proposed IDs; not additional product scope)
- UX-G01: RESOLVED V28: templateId + explicit templateVersionId mandatory, ownership and active guard, computedReturnAt; readback canonical.
- UX-G02: route-leg records no geometry; schematic map only until route polyline source verified. Reference image not a chart/navigation source.
- UX-G03: insert-stop preview options are summaries, not complete mutation payload; re-preview full candidate and preserve IDs. No arbitrary shift.
- UX-G04: PublicCruiseDetail cabin type counts vs QuoteRoomSelection physical cruiseCabinId; verify public selection contract. No internal API exposure.
- UX-G05: RESOLVED for offering/window/package/cost readback via V27 GET lists; no single window GET. General draft PATCH/DELETE remains separate.
Each gate is a contract verification/dependency, not a confirmed bug or approval. See SCREEN_CONTRACTS. CF-01..04, CF-09 and ITX-OQ04 approved; other gates unchanged unless explicitly listed.

## P03 authorization — 16/12/2026
PO explicitly requested complete Product Specification V28, update Context Pack, P02 delta and master implementation prompt. Scope FE-only P03 + P02 delta, no BE/Mobile, no duplicate audit. Git write/deploy not authorized. See P03_PRODUCT_SPEC.md.

## V37 consolidated delta & open contract gaps — 17/12/2026
- **P01–P03 V28 merged to FE `main` (`b9b26785`, PR #141):** PO UX accepted.
- **BE V37 alignment (`a6f32909`, 292 ops):** Synchronized on `feat/p01-p03-v37-alignment` preserving all approved decisions (`CF-01–04`, `CF-09`, `ITX-OQ04`).
- **`SUPPLIER_CRUISE_DISCOVERY_CONTRACT_GAP` (OPEN):** BE V37 `GET /api/cruises` is internal staff-only and `/api/supplier/me/...` has no supplier cruise discovery list endpoint; FE implemented assigned ASM shore confirmation (`GET/POST/revoke`) and did not bypass internal cruise authorization for `SUPPLIER`.
- **P04 handoff open items (documentation only):** Public 3D pre-booking disclosure (`CF-06`), refund/payout policy (`CF-05`), SMTP/SMS provider configuration, capacity vs actual offering windows, and idempotency fingerprint passenger/contact fields remain OPEN for P04.
- **Deferred P2:** Role-specific dashboards (`GET /api/dashboards/*`, `GET /api/supplier/me/analytics`) deferred cleanly to avoid diluting P0/P1 acceptance gates or altering PO-accepted P01–P03 navigation.

## SC-FE Smart Data Entry & Backend Dependencies — 17/12/2026
- **`SC-DEC-01` (APPROVED — PO):** Option C — Structured Data & Backend Business Validation. FE implements only independent smart data entry & decision support improvements without Option B workarounds for missing Backend contracts.
- **Backend Business Handoff Dependencies (PENDING BE — `SC-BE01..06`):**
  - `SC-BE01` / `SC-BE02`: Structured operating/service conditions for onboard placements & shore locations (FE retains existing text `operatingConditions` honestly).
  - `SC-BE03`: Supplier cruise discovery endpoint (`SUPPLIER_CRUISE_DISCOVERY_CONTRACT_GAP`; ASM shore confirmation uses authorized supplier onshore offerings picker).
  - `SC-BE04` (`SC-BE04_ADMIN_SUPPLIER_LOOKUP_PENDING`): Admin-authorized supplier lookup for `SUPPLIER` account invitation (`CommercialCatalog.java` currently denies `ADMIN` on `GET /api/suppliers`; FE keeps manual supplier ID fallback with clear explanation and zero RBAC bypass).
  - `SC-BE05`: Unbound cabin candidate projection / atomic batch cabin provisioning (FE currently assists single-cabin creation from `matchedModel.version.manifest.cabins`).
  - `SC-BE06`: Canonical POS device type catalogue (`V7` uses free regex varchar; FE keeps confirmed `HANDHELD_POS` localization).
