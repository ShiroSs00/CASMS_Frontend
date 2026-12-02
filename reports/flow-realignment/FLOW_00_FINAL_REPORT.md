# CASMS — FLOW-00 FINAL: Báo cáo Rà soát Nghiệp vụ, Kiến trúc, UX/UI & Sẵn sàng Triển khai (Business & Workflow Realignment)

> **Dự án:** CASMS — Cruise Activity and Service Management System (`FA26SE084 – SEP490`, FPT University)  
> **Ngày thực hiện audit:** `2026-12-02`  
> **Thẩm quyền pha:** **FLOW-00 ONLY (Read-Only Audit & Architecture Blueprint)** — không sửa mã nguồn sản phẩm, không tạo/chạy migration mới, không sửa RBAC, không commit/push/merge/deploy, bảo toàn nguyên vẹn toàn bộ kết quả `R00–R09` và `INT-01`.  
> **Kết luận sẵn sàng:** **`FLOW-00 FINAL NOT READY — BUSINESS DECISION REQUIRED.`** *(Cần chủ sản phẩm chốt 4 quyết định nghiệp vụ trọng yếu `OQ-01`, `OQ-03`, `OQ-05`, `OQ-11` — đã có khuyến nghị cụ thể dựa trên bằng chứng mã nguồn tại Mục R — và hợp nhất nhánh `R00–R09` với `origin/main` trước khi mở `FLOW-01`.)*

---

## A. Executive Summary

### A.1 Trạng thái Baseline Git & Phân nhánh thực tế (`2026-12-02`)

| Repository | Nhánh hiện tại | Local `HEAD` | Remote `origin/main` | Độ lệch & Working Tree |
|---|---|---|---|---|
| **CASMS_Backend** | `main` | `1b1e40b96098fb0be7ce8309c8e1a82a48680fe4` | `086e2a73d4cacfa197bb6ee3105f190ca6cb23e9` | `origin/main` đi trước 4 commit (`995b229`, `f1adbce`, `5dbb2b3`, `086e2a7`); chỉ 1 tệp giao nhau là `.github/workflows/operational-master-data.yml`. Working tree chứa toàn bộ thay đổi đã nghiệm thu của `R00–R07` (24 tệp modified, đã vượt qua 49/49 test PG16 tại `R09`). |
| **CASMS_Frontend** | `main` | `0a3007ea5facd1faf7f136ad11a37c8c7ebdc939` | `0a3007ea5facd1faf7f136ad11a37c8c7ebdc939` | Đồng bộ với `origin/main` về commit; working tree chứa toàn bộ thay đổi `R01–R07` (12 tệp modified tại `CASMS_WebAdmin`, ESLint + Vite/TS build PASS tại `R09`). |

- **Flyway active track (`CASMS_Backend`):** `src/main/resources/db/migration/V1__initial_schema.sql` .. `V18__refund_completed_reference_uniqueness.sql` (được khóa checksum tại `src/test/resources/flyway/migration-checksums.properties`, `MigrationChecksumLockTest` 3/3 PASS). Các tệp `V98`, `V109`, `V112`, `V134`, `V136`, `V142`, `V146` đã nằm trong `src/main/resources/db/legacy-migration/`, không phải migration triển khai mới.
- **Trạng thái SPO/FLOW trước đó:** Không có mã sản phẩm `FLOW-01..09` hay `SPO` triển khai dở dang trong working tree; toàn bộ mã nguồn phản ánh đúng baseline `INT-01` + `R00–R09`.

### A.2 Các vấn đề nghiệp vụ & kỹ thuật đã xác minh bằng mã nguồn (AS-IS)

1. **Sai lệch luồng vai trò so với yêu cầu chủ sản phẩm:** `StaffingWorkflowService.transitionV2()` (L1049–1140) và `ready()` (L1380–1425) đang bắt buộc bước xác nhận **lần 2** của `SHIP_MANAGER` (`HR_SUBMITTED → SHIP_CONFIRMED → PLANNER_CONFIRMED`), trái với luồng mục tiêu đã chốt `CRM → ASM → SHIP MANAGER → HR MANAGER → CRM → OPERATIONS MANAGER`. Đáng chú ý, ràng buộc DB `staffing_request_ops_approval_check` trong `V1__initial_schema.sql` (L8775–8779) cho `workflow_version = 'V2'` **không hề yêu cầu `ship_confirmed_by IS NOT NULL`** — điểm nghẽn nằm hoàn toàn ở tầng Java/FE.
2. **Phụ thuộc vòng (Circular Dependency) ở chọn gói & chuẩn bị ASM:** `CruisePlanPackageSelectionService.save()` (L46) gọi `CruisePackageService.validPlanChoice()` (L416–421), vốn yêu cầu `DepartureFarePackage` (do ASM tạo), giá đã `SUBMITTED`/`APPROVED` và mọi quyền lợi phải được gắn `DepartureCruisePackageBenefit` + vượt qua `serviceAvailableOnCruise()` (vốn lại phụ thuộc bố trí tàu). CRM không thể chốt ý định gói trước khi ASM làm, còn ASM không có nguồn gói dự kiến để tính dịch vụ thiếu.
3. **Thiếu mô hình dịch vụ walk-in (`requires_schedule = false`) & ép nhập `location` sớm:** `CruiseWorkHandoffService.asmIssues()` (L308–348) chỉ kiểm tra `s.requires_schedule = true` trong `ServiceSchedule` và chặn `trim(w.location) = ''`; `ServiceScheduleManagementService.configure()` (L186–195) ném lỗi nếu `location` rỗng hoặc `!service.isRequiresSchedule()`; view `StaffingPlannedOnboardService` (`V1__initial_schema.sql` L8692–8698) chỉ đọc từ `ServiceSchedule`.
4. **Định biên nhân sự chưa tính chồng lấn thời gian & cấm nhân viên phục vụ đa dịch vụ không trùng giờ:** `StaffingWorkflowService.readServiceNeeds()` (L568–572) dùng `MAX(w.required_staff_count)` từng dịch vụ riêng lẻ; `CruiseStaffWorkService.assignService()` (L185) gọi `endService()` đóng ca dịch vụ cũ ngay khi gán dịch vụ mới, và `candidates()` (L108) khóa nhân viên là `ALREADY_ASSIGNED` nếu đang có bất kỳ `service_id` nào.
5. **Trùng lặp phê duyệt ở CRM/OPS & phân mảnh màn hình Ship Manager:** Ship Manager đang phải xử lý tách rời ở `ServiceLocationInboxPage` (`CruiseServiceLocationService.review()`) và `StaffingV2` (`StaffingWorkflowService.placeV2()`). OPS phải duyệt tách rời `StaffingRequest.OPS_APPROVED` và `CruisePlanReview.APPROVED` rồi mới `SET_READY`.
6. **Lỗi hiển thị tên nhân viên bằng `username`/email:** `CruiseStaffService.toResponse()` (L388) gán `.fullName(staff.getUser().getUsername())`; `CruiseStaffService.staffOptions()` (L96), `StaffingWorkflowService.staffRoster()` (L1620), và `CruiseStaffWorkService.candidates()` (L105) đều chỉ đọc `u.username` thay vì join `Employee.full_name`.
7. **UX/UI thiếu phân trang, nhiều form lặp & sai chuẩn giờ 24h:** `ServiceLocationRequests.tsx` (L79–86) lặp lại 1 `<form>` đầy đủ kèm nút gửi riêng cho mỗi dịch vụ đã chọn; 9 màn hình/bảng đa bản ghi cốt lõi chưa có phân trang (`StaffingInboxPage`, `StaffingV2`, `CruiseWorkHandoff`, `ServiceLocationInboxPage`, `PlanPackageSelection`, `CruisePrograms`, `CruiseStaffAssignments`, `CruisePlanReview`, `TripSchedulePage`); 44 tệp trong `CASMS_WebAdmin/src` dùng `<input type="time">`, `<input type="datetime-local">` hoặc `Intl.DateTimeFormat` thiếu `hourCycle: 'h23'` (kể cả `journeyTime()` tại `shared/lib/journey-time.ts` L41).

### A.3 Rủi ro trọng yếu & Giới hạn kiểm chứng
- **Rủi ro trọng yếu:** Sửa `StaffingWorkflowService` không cẩn thận có thể làm vỡ tương thích lịch sử (`LEGACY`/`V2` `SHIP_CONFIRMED`), hoặc phá vỡ `RG-12` trong `CASMS_REQUIREMENT_DECISION_LOG.md` (cần cập nhật phụ lục sửa đổi `RG-12` theo quyết định mới của chủ sản phẩm).
- **Giới hạn phạm vi:** Tài liệu Google Drive ngoài workspace không truy cập trực tiếp được; toàn bộ phân tích đối chiếu dựa trên `CASMS_REQUIREMENT_DECISION_LOG.md`, `design-systems/ocevie/DESIGN.md`, `tokens.css`, mã nguồn thực tế BE/FE và schema `V1..V18`. Chưa chạy lại E2E cho các tính năng tương lai `FLOW-01..09`.

---

## B. Luồng AS-IS và TO-BE (Swimlane & Ranh giới Mainflow)

### B.1 Ranh giới sở hữu & phụ thuộc giữa MF1, MF2, MF3, MF4

```mermaid
flowchart LR
  subgraph MF1["MF1 — Ship Management (Tài nguyên vật lý bền vững)"]
    S1["Ship, ShipModel (READY), Deck, Cabin"]
    S2["ShipModelObject (SERVICE / ACTIVITY_SPACE)"]
    S3["PosTerminal (area_object_id vật lý) & PosTerminalArea"]
  end

  subgraph MF2["MF2 — Itinerary Management (Nguồn kế hoạch tái sử dụng)"]
    T1["Trip & TripScheduleVersion (FINALIZED)"]
    T2["Days, Port Calls, Relative Schedule"]
    T3["Catalog-based Planned Program (không chứa POS/nhân sự cụ thể)"]
  end

  subgraph MF3["MF3 — Trip Registration & CruisePlanMainflow (Hồ sơ chuyến cụ thể)"]
    C1["Stage A: CRM khởi tạo chuyến, chọn Ship, Intent gói, Budget"]
    C2["Stage B: ASM bù dịch vụ gói, khung giờ, hoạt động, tour, đề xuất boong"]
    C3["Stage C: Ship Manager gắn khu vực vật lý & tái sử dụng/cấu hình POS"]
    C4["Stage D: HR phân công điều hành chuyến & nhân sự theo khung giờ"]
    C5["Stage E: CRM rà soát tổng thể & trình duyệt"]
    C6["Stage F: OPS phê duyệt hồ sơ -> SET_READY -> openForSale() -> Booking"]
  end

  subgraph MF4["MF4 — Trip Operation (Thực thi vận hành)"]
    O1["Service Fulfillment, POS Sessions, Activity Attendance, Excursions"]
  end

  MF1 -->|"Cung cấp tài nguyên vật lý bền vững"| C1
  MF1 -->|"Khu vực & POS bền vững"| C3
  MF2 -->|"Materialize snapshot lịch trình"| C1
  C1 --> C2 --> C3 --> C4 --> C5 --> C6
  C6 -->|"Dữ liệu vận hành đã phê duyệt"| O1
```

### B.2 Sơ đồ AS-IS (Staffing V2 + CruisePlanReview hiện tại — 7 bước + 2 lần duyệt OPS)

```mermaid
flowchart TD
  A1["CRM: Tạo chuyến + Budget + Gửi StaffingRequest<br/>POST /cruises/{id}/staffing-requests"] -->|"PENDING_ASM"| B1
  B1["ASM: Cấu hình chương trình + Đề xuất boong rời rạc<br/>POST /cruise/{id}/service-locations + HANDOFF COMPLETE"] -->|"PENDING_SHIP_REVIEW"| C1
  C1["Ship Manager (Lần 1): Mở khu vực, gắn POS, đặt dịch vụ<br/>PUT /staffing-requests/{id}/ship-plan & service-placements<br/>+ Duyệt rời tại /service-locations/{sid}/review"] -->|"SHIP_CHECKED -> SENT_TO_HR"| D1
  D1["HR Manager: Gán nhân sự dịch vụ (1 dịch vụ/người) & hoạt động<br/>PUT /service-assignments & /needs"] -->|"HR_SUBMITTED"| C2
  C2["Ship Manager (Lần 2 — DƯ THỪA): Xác nhận lại sau HR<br/>POST /staffing-requests/{id}/SHIP_CONFIRMED"] -->|"SHIP_CONFIRMED"| E1
  E1["CRM: Chọn gói (bị kẹt nếu ASM chưa submit giá/binding)<br/>+ Xác nhận Staffing (PLANNER_CONFIRMED)<br/>+ Trình CruisePlanReview (SUBMIT)"] -->|"PLANNER_CONFIRMED + SUBMITTED"| F1
  F1["OPS: Duyệt 2 lần tách rời<br/>1) StaffingRequest OPS_APPROVED<br/>2) CruisePlanReview APPROVED -> SET_READY"]
```

### B.3 Sơ đồ TO-BE (6 chặng chuẩn hóa — bỏ xác nhận lần 2 bắt buộc của Ship Manager)

```mermaid
flowchart TD
  subgraph CRM_A["Stage A — CRM Initial Planning (G01)"]
    T_A["CRM: Chọn TripVersion + Ship + Preliminary Package Intent + Operating Budget<br/>Hành động: Dispatch hồ sơ chuẩn bị -> PENDING_ASM"]
  end

  subgraph ASM_B["Stage B — ASM Program & Coverage (G02, G03)"]
    T_B["ASM: Đối chiếu MissingServices = RequiredServices - PlannedServices<br/>Bổ sung batch + Khung giờ 24h + Định biên + Hoạt động/Tour + Đề xuất boong batch<br/>Hành động: Hoàn tất chương trình -> PENDING_SHIP_REVIEW"]
  end

  subgraph SHM_C["Stage C — Ship Manager Placement & Persistent POS (G04)"]
    T_C["Ship Manager: Xem đề xuất boong -> Chọn khu vực vật lý<br/>Tái sử dụng POS sẵn có / Cấu hình POS thiếu -> Lưu placement<br/>Hành động: Xác nhận phương án tàu -> SENT_TO_HR"]
  end

  subgraph HR_D["Stage D — HR Leadership & Flexible Staffing (G05, G06)"]
    T_D["HR Manager: 1) Gán điều hành chuyến (khác Captain)<br/>2) Phân công nhân sự theo khung giờ [start, end) không chồng lấn<br/>Kiểm tra phủ đủ ca & không xung đột -> HR_SUBMITTED"]
  end

  subgraph CRM_E["Stage E — CRM Final Integrated Review (G07)"]
    T_E["CRM: Rà soát trực tiếp từ HR_SUBMITTED (không chờ Ship lần 2)<br/>Đối chiếu ASM + Ship fingerprint + HR coverage + Gói/Giá thương mại<br/>Hành động: Trình duyệt tổng thể -> PLANNER_CONFIRMED + Plan SUBMITTED"]
  end

  subgraph OPS_F["Stage F — Operations Manager Approval (G08)"]
    T_F["OPS: Duyệt hồ sơ tổng hợp (1 quyết định điều phối cho phiên bản hiện tại)<br/>-> OPS_APPROVED + Plan APPROVED (tách biệt SET_READY & openForSale)"]
  end

  T_A -->|"G01 PASS"| T_B
  T_B -->|"G02 + G03 PASS"| T_C
  T_C -->|"G04 PASS (bỏ CRM trung gian)"| T_D
  T_D -->|"G05 + G06 PASS (trực tiếp sang CRM)"| T_E
  T_E -->|"G07 PASS"| T_F

  T_C -.->|"Boong không phù hợp (SHIP_RETURN_ASM)"| T_B
  T_D -.->|"Thiếu nhân sự do chồng giờ (HR_RETURN_ASM) / Lỗi khu vực (HR_RETURN_SHIP)"| T_B
  T_D -.->|"Lỗi khu vực/POS"| T_C
  T_E -.->|"Trả đúng vai trò thiếu (CRM_RETURN_HR / CRM_RETURN_SHIP / CRM_RETURN_ASM)"| T_D
  T_F -.->|"OPS_RETURN_CRM + REQUEST_REVISION"| T_E
```

### B.4 Bảng Swimlane chi tiết TO-BE (6 chặng)

| Chặng | Role | Màn hình FE | Hành động chính | API (Hiện có / Đề xuất) | Trạng thái sau hành động | Đầu ra lưu bền vững | Cổng | Người nhận tiếp | Luồng trả lại |
|---|---|---|---|---|---|---|---|---|---|
| **Stage A** | `CRUISE_MANAGER` | `CruisePlanWorkspace.tsx` + `PlanPackageSelection.tsx` (Intent) | Lập chuyến, chọn tàu, chọn **gói dự kiến (Template Version)**, lưu ngân sách, gửi chuẩn bị | `POST /cruises/{id}/staffing-requests` + `PUT /cruises/{id}/package-intents` *(đề xuất)* | `PENDING_ASM` + `Handoff(ASM)=PENDING` | `Cruise`, `CruisePackageIntent`, `StaffingRequest`, `CruiseWorkHandoff` | `G01` | `ACTIVITY_SERVICE_MANAGER` | CRM tự rút/sửa khi `DRAFT` |
| **Stage B** | `ACTIVITY_SERVICE_MANAGER` | `CruisePrograms.tsx` + `PackageCoverageWorkspace` *(mới)* + `ServiceLocationRequests.tsx` (Batch) | Bù dịch vụ thiếu theo lô, tạo khung giờ vận hành (24h), gán hoạt động/tour, đề xuất boong theo lô, hoàn tất | `POST /cruises/{id}/package-coverage/supplement` *(đề xuất)*, `POST /cruise/{id}/service-locations/batch` *(đề xuất)*, `POST /cruises/{id}/handoffs/ASM/COMPLETE` | `PENDING_SHIP_REVIEW` + `Handoff(ASM)=COMPLETED` | `CruisePlannedService`, `ServiceSchedule`/Operational Windows, `CruiseServiceLocationRequest`, `OnboardActivity`, `ShoreExcursion` | `G02`, `G03` | `SHIP_MANAGER` (hoặc `HR_MANAGER` bootstrap nếu chưa có SM) | `ASM` có thể `RETURN` về CRM nếu đề bài/tàu bất khả thi |
| **Stage C** | `SHIP_MANAGER` | `StaffingV2.tsx` (Placement & Persistent POS) | Rà soát đề xuất boong, chọn khu vực vật lý, tái sử dụng/bổ sung POS, xác nhận bố trí | `PUT /cruises/staffing-requests/{id}/ship-plan`, `area-pos`, `service-placements`, `POST .../SHIP_CHECKED` | `SENT_TO_HR` + lưu `ship_review_fingerprint` | `StaffingActiveArea`, `StaffingServicePlacement`, `PosTerminal`/`PosTerminalArea` (bền vững trên tàu) | `G04` | `HR_MANAGER` | `SHIP_RETURN_ASM` → `PENDING_ASM` (bảo toàn việc hợp lệ) |
| **Stage D** | `HR_MANAGER` | `StaffingV2.tsx` (HR Leadership-first Workspace) | Gán điều hành vận hành chuyến (tách `CAPTAIN`), gán nhân sự dịch vụ/hoạt động/tour theo khung giờ `[start, end)`, nộp phương án | `POST /cruises/{id}/staff`, `PUT /staffing-requests/{id}/window-assignments` *(đề xuất)*, `POST .../HR_SUBMITTED` | `HR_SUBMITTED` | `CruiseStaff`, `CruiseStaffDuty` / `StaffWindowAssignment`, `AreaStaffAssignment` | `G05`, `G06` | `CRUISE_MANAGER` *(trực tiếp, không qua SM lần 2)* | `HR_RETURN_SHIP` → `PENDING_SHIP_REVIEW`; `HR_RETURN_ASM` *(đề xuất)* khi chồng giờ dịch vụ |
| **Stage E** | `CRUISE_MANAGER` | `CruisePlanWorkspace.tsx` (Final Review) + `CruisePlanReview.tsx` | Rà soát hồ sơ tích hợp (ASM + Ship + HR + Gói thương mại & Giá), trình duyệt | `POST /cruises/staffing-requests/{id}/PLANNER_CONFIRMED` + `POST /cruises/{id}/plan-review/SUBMIT` *(điều phối đồng bộ)* | `PLANNER_CONFIRMED` + `CruisePlanReview=SUBMITTED` | Snapshot hồ sơ đóng băng, `fingerprint`, `CruisePlanPackageSelection` | `G07` | `OPERATIONS_MANAGER` | `CRM_RETURN_HR`, `CRM_RETURN_SHIP`, `CRM_RETURN_ASM` |
| **Stage F** | `OPERATIONS_MANAGER` | `CruisePlanQueuePage.tsx` + `CruisePlanReview.tsx` | Rà soát tổng thể và phê duyệt 1 lần cho phiên bản hiện tại (tách biệt `SET_READY` và `openForSale`) | `POST /cruises/{id}/plan-review/APPROVE` *(điều phối nguyên tử cùng `OPS_APPROVED`)* | `OPS_APPROVED` + `CruisePlanReview=APPROVED` | `StaffingDecision`, `CruisePlanEvent`, `DepartureFarePackagePrice=APPROVED` | `G08` | `CRUISE_MANAGER` / `OPERATIONS_MANAGER` (`SET_READY` → `openForSale`) | `OPS_RETURN_CRM` + `REQUEST_REVISION` |

---

## C. Circular Dependency Register (Sổ đăng ký Phụ thuộc vòng)

| ID | Tên phụ thuộc vòng | Bằng chứng mã nguồn (File & Dòng) | Tác động nghiệp vụ thực tế | Giải pháp kiến trúc đề xuất | Pha giải quyết |
|---|---|---|---|---|---|
| **CD-01** | **Chọn gói thương mại CRM ↔ Chuẩn bị dịch vụ ASM** | `CruisePlanPackageSelectionService.java` L46 (`validPlanChoice`); `CruisePackageService.java` L210–217 (`createOffer` yêu cầu `ASM`), L351–385 (`eligibility` đòi `BENEFIT_OCCURRENCE_UNBOUND`, `SERVICE_NOT_AVAILABLE_ON_SHIP`, `INCLUDED_BENEFIT_UNAVAILABLE`), L397–414 (`planPrice` đòi `SUBMITTED`/`APPROVED`). | CRM không thể chọn gói cho chuyến trước khi ASM tạo offer, gắn occurrence, đặt giá và Ship Manager bố trí xong tàu; ngược lại ASM không biết CRM định bán gói nào để tính `RequiredServices`. | Tách **6 mức hợp lệ**: (1) CRM chọn **Preliminary Package Intent** từ `publishedShipTemplates(shipId)` (`FarePackageTemplateVersion` đã `PUBLISHED`, `CruisePackageService.java` L103–121 đã hỗ trợ `CRUISE_MANAGER`); (2) ASM tính `RequiredServices` từ intent; (3) Ship đặt khu vực/POS; (4) HR phân công; (5) Final commercial offer & price review; (6) Public sale eligibility. | `FLOW-01` |
| **CD-02** | **ASM tạo khung giờ dịch vụ ↔ Ship Manager chọn khu vực vật lý** | `ServiceScheduleManagementService.java` L186–187 (`if (location == null \|\| location.isBlank()) throw ...`); `CruiseWorkHandoffService.java` L334 (`trim(w.location)=''` bị đánh `SERVING_WINDOW_INVALID`). | ASM phải nhập `location` văn bản tự do khi tạo `ServiceSchedule` ở Stage B trước khi Ship Manager chọn khu vực vật lý (`ShipModelObject`) ở Stage C, tạo dữ liệu địa điểm giả hoặc mâu thuẫn. | Phân tách địa điểm theo giai đoạn: ở Stage B (onboard), cho phép `location` suy ra từ boong đề xuất (`deck_id`) hoặc trạng thái `PENDING_SHIP_PLACEMENT`; Stage C gán `area_object_id` thực tế. Giữ nguyên yêu cầu địa điểm bắt buộc đối với dịch vụ bờ (`cruiseStopId != null`). | `FLOW-02`, `FLOW-03`, `FLOW-04` |
| **CD-03** | **Thiếu `SHIP_MANAGER` ↔ Thứ tự HR sau Ship Manager** | `CruiseWorkHandoffService.java` L254–294 (`STAFFING_SHIP_MANAGER_NEEDED`); `StaffingWorkflowService.java` L315–330 (`cruisesWithoutShipManager`) & L1225–1239 (`notifyNext`). | Trong luồng TO-BE, HR chỉ nhận hồ sơ chính ở Stage D sau khi Ship Manager hoàn tất Stage C; nhưng nếu chuyến chưa được gán `SHIP_MANAGER` trong `CruiseStaff`, không ai nhận được Stage C → deadlock. | Tái sử dụng cơ chế bootstrap sẵn có nhưng nâng cấp thứ tự ưu tiên: (1) Nếu tàu đã có `Ship.created_by_ship_manager_id` hoặc `CruiseStaff(SHIP_MANAGER)` hợp lệ → gợi ý/gán sẵn khi CRM khởi tạo; (2) Nếu vẫn thiếu, kích hoạt cảnh báo ưu tiên cho `HR_MANAGER` qua `cruisesWithoutShipManager` ngay từ `PENDING_ASM`/`PENDING_SHIP_REVIEW` để gán riêng `SHIP_MANAGER` (không tạo thêm 1 vòng duyệt HR). | `FLOW-03`, `FLOW-06` |
| **CD-04** | **Duyệt `StaffingRequest.OPS_APPROVED` ↔ Duyệt `CruisePlanReview.APPROVED`** | `StaffingWorkflowService.java` L1067 (`OPS_APPROVED`), L1380 (`ready()`); `CruiseMainflowService.java` L366, L828–839 (lọc bỏ `STAFFING_APPROVAL_REQUIRED` khỏi `readyBlockers` của plan review), L1048 (`transition`). | CRM và OPS phải bấm xác nhận/duyệt ở 2 màn hình riêng (`StaffingV2` và `CruisePlanReview`) cho cùng một quyết định phê duyệt hồ sơ chuyến; hoặc có thể duyệt `CruisePlanReview` khi nhân sự chưa xong rồi bị kẹt ở `openForSale()`. | Gộp bước duyệt cuối cùng của OPS vào 1 điểm quyết định nhất quán cho cùng phiên bản hồ sơ (chi tiết tại `OQ-11`): trong cùng transaction khi OPS duyệt `CruisePlanReview.APPROVE`, kiểm tra và chốt đồng bộ `StaffingRequest.OPS_APPROVED` (hoặc yêu cầu bằng chứng `HR_SUBMITTED` + `ship_review_fingerprint` hợp lệ ngay tại `G07`/`G08`), giữ tách biệt `SET_READY` và `openForSale()`. | `FLOW-07`, `FLOW-08` |
| **CD-05** | **Dịch vụ walk-in (`requires_schedule = false`) ↔ Bằng chứng phủ dịch vụ ASM & Ship** | `CruiseWorkHandoffService.java` L314 (`AND s.requires_schedule`); `ServiceScheduleManagementService.java` L194–195 (`!service.isRequiresSchedule()`); `V1__initial_schema.sql` L8692 (`StaffingPlannedOnboardService` chỉ đọc `ServiceSchedule`). | Dịch vụ không đặt lịch trước (walk-in như quầy bar, hồ bơi, nhà hàng tự chọn) không thể tạo `ServiceSchedule` → không xuất hiện trong `StaffingPlannedOnboardService` → Ship Manager không thấy để đặt khu vực/POS và HR không thấy định biên nhân sự. | Bổ sung bảng nguồn chuẩn `CruisePlannedService` (hoặc cột phân loại `window_kind = OPERATIONAL \| RESERVATION`) để cả dịch vụ đặt lịch và walk-in đều có bản ghi kế hoạch chuẩn, khung giờ vận hành và nhu cầu nhân sự mà không tạo slot đặt chỗ giả. | `FLOW-01`, `FLOW-04` |
| **CD-06** | **Xác nhận boong rời (`CruiseServiceLocationService`) ↔ Đặt khu vực (`StaffingWorkflowService`)** | `CruiseServiceLocationService.java` L148–178 (`review()` tự gọi `deckServices.assign()`); `StaffingWorkflowService.java` L1268 (`placeService()`), L1585 (đọc `CruiseServiceLocationRequest` chỉ để hiển thị gợi ý). | Ship Manager phải vào 2 màn hình (`ServiceLocationInboxPage` và `StaffingV2`) để xác nhận cùng 1 dịch vụ. | Chuyển `CruiseServiceLocationRequest` thành **đề xuất boong (deck proposal)** đầu vào cho `StaffingV2`; khi Ship Manager đặt dịch vụ vào khu vực vật lý hợp lệ tại `StaffingV2`, hệ thống tự động đồng bộ trạng thái `CONFIRMED` cho đề xuất tương ứng và ghi audit (giữ endpoint cũ tương thích ngược). | `FLOW-02`, `FLOW-03` |

---

## D. Role & Permission Matrix (Ma trận Vai trò & Quyền hạn)

*(Đối chiếu trực tiếp từ `Role.java`, `UserRole` check constraint tại `V1__initial_schema.sql` L8867, `CruiseWorkHandoffService.java`, `StaffingWorkflowService.java`, `CruiseStaffService.java`, `CruiseMainflowService.java`.)*

| Role (`UserRole`) | Phạm vi gán (Assignment Scope) | Nhiệm vụ sở hữu (Task Ownership) | Quyền đọc/ghi BE thực tế | Thẩm quyền hoàn tất (Completion Authority) | Ràng buộc tách biệt (Maker-Checker / Restrictions) |
|---|---|---|---|---|---|
| **`CRUISE_MANAGER`** (`CRM`) | `Cruise.preparation_coordinator_id = actor` (hoặc `Trip.created_by_user_id` nếu chưa gán coordinator) | Stage A (khởi tạo chuyến, chọn tàu, intent gói, budget, gửi chuẩn bị); Stage E (rà soát tổng thể & trình duyệt) | `CRUISE_CREATE`, `CRUISE_UPDATE_DRAFT`, `CRUISE_PREPARATION_SUBMIT`, `CRUISE_READ` | `G01` (`submit` staffing/handoff), `G07` (`PLANNER_CONFIRMED`, `CruisePlanReview.SUBMIT`) | Không tự cấu hình dịch vụ/POS/nhân sự thay bộ phận khác; không tự duyệt thay `OPS` (`SELF_APPROVAL_FORBIDDEN`). |
| **`ACTIVITY_SERVICE_MANAGER`** (`ASM`) | Global role `ACTIVITY_SERVICE_MANAGER` + khóa độc quyền theo `CruiseWorkHandoff(ASM).assignee_id` khi `IN_PROGRESS` (`R04`) | Stage B (bù dịch vụ gói, khung giờ vận hành, định biên dịch vụ, hoạt động trên tàu, tour bờ, đề xuất boong, cấu hình giá gói) | `TOUR_PACKAGE_MANAGE`, `CRUISE_READ` | `G02`, `G03` (`HANDOFF ASM COMPLETE`) | Không chọn khu vực vật lý/POS (`SHIP_MANAGER`), không gán nhân sự (`HR_MANAGER`), bị khóa sửa ngay sau khi `COMPLETED` hoặc `StaffingRequest` qua `PENDING_ASM`. |
| **`SHIP_MANAGER`** (`SHM`) | `CruiseStaff(cruise_id, user_id, role_in_cruise='SHIP_MANAGER', status='ACTIVE')` | Stage C (mở khu vực phục vụ, tái sử dụng/cấu hình POS bền vững, đặt dịch vụ vào khu vực vật lý, xác nhận phương án tàu) | `CRUISE_PREPARATION_READ`, `SHIP_READ`, POS/Area management authorities | `G04` (`SHIP_CHECKED` → `SENT_TO_HR`) | Không được là người tạo yêu cầu (`actor != requested_by`); **không còn bước xác nhận lần 2 bắt buộc sau HR** trên luồng chuẩn. |
| **`HR_MANAGER`** (`HR`) | Global role `HR_MANAGER` (không quản lý tài khoản có role `ADMIN`) | Bootstrap `SHIP_MANAGER` khi thiếu; Stage D (gán điều hành chuyến, vị trí bắt buộc, nhân sự dịch vụ/hoạt động/tour theo khung giờ, xử lý xung đột) | `CRUISE_STAFF_ASSIGN`, `CRUISE_STAFF_READ`, `CRUISE_STAFF_REMOVE`, `USER_CREATE` | `G05`, `G06` (`HR_SUBMITTED` → trực tiếp sang CRM) | Không tự sửa giờ dịch vụ/hoạt động thay ASM; không tự duyệt thay CRM/OPS (`requireIndependentReviewer`). Xem read-only sau khi gửi (`HR-UX-05`). |
| **`OPERATIONS_MANAGER`** (`OPS`) | Global role `OPERATIONS_MANAGER` | Stage F (rà soát tổng thể hồ sơ đã trình, phê duyệt kế hoạch & phương án nhân sự, xác nhận `SET_READY`, mở bán) | `CRUISE_VALIDATE`, `CRUISE_PRICING_APPROVE`, `CRUISE_READ` | `G08` (`OPS_APPROVED` + `CruisePlanReview.APPROVE`), `SET_READY` (riêng) | Bắt buộc khác người lập/nộp (`actor != submitted_by`, `actor != requested_by`, `actor != price.createdBy/submittedBy`). |
| **`ONBOARD_STAFF`** | `CruiseStaff(role_in_cruise='ONBOARD_STAFF')` + `AreaStaffAssignment` + `CruiseStaffDuty` | Thực thi dịch vụ, hoạt động, POS ở MF4 | `POS_ACCESS`, Task Workspace read/execute | Không có quyền trong luồng lập kế hoạch MF2–MF3 | Không bị ép 1 dịch vụ duy nhất khi các khung giờ không chồng lấn. |
| **`CAPTAIN`** *(vai trò chuyến trong `CruiseStaff.role_in_cruise`)* | `CruiseStaff(role_in_cruise='CAPTAIN')` | Chỉ huy hàng hải/điều khiển tàu | Không là global RBAC role trong `UserRole` | Không thay thế điều hành vận hành dịch vụ trên tàu | Tách biệt hoàn toàn với người điều hành vận hành chuyến (`HR-BR-02`). |

---

## E. Business Rule Matrix (Ma trận Quy tắc Nghiệp vụ)

| ID | Quy tắc | Nguồn / Ánh xạ chuẩn | Trạng thái QĐ | Vai trò chịu trách nhiệm | Tiền điều kiện | Kiểm tra hợp lệ (Validation) | Hậu điều kiện | Thực thi BE | Hành vi FE | Phụ thuộc dữ liệu | Xử lý lỗi | Bằng chứng kiểm thử |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **FLOW-BR-01** | Luồng chuẩn 6 chặng `CRM → ASM → Ship Manager → HR → CRM → OPS` | Owner FLOW-00 (sửa đổi `RG-12` cũ) | APPROVED (cần cập nhật phụ lục `RG-12`) | Tất cả 5 vai trò | Chuyến `DRAFT` có nguồn lịch trình & tàu | Đúng thứ tự chuyển trạng thái | Chuyển đúng người nhận tiếp theo | `StaffingWorkflowService`, `CruiseWorkHandoffService`, `CruiseMainflowService` | Timeline tiến độ 6 bước đồng bộ | `StaffingRequest`, `CruiseWorkHandoff`, `CruisePlanReview` | `409 STAFFING_INVALID_TRANSITION` | Planned: `F00-T03` |
| **FLOW-BR-02** | Mọi cổng hoàn tất (`G01–G08`) bắt buộc thực thi phía BE | `AGENTS.md`, FLOW-00 §5 | APPROVED | System / BE | Nhận request chuyển trạng thái | Kiểm tra đủ bằng chứng DB trong transaction khóa | Ghi `StaffingDecision`/`CruisePlanEvent` | `@Transactional` + `FOR UPDATE` | Disable nút theo điều kiện + hiển thị blocker từ BE | Toàn bộ bảng liên quan | `422`/`409` kèm danh sách `blockers`/`issues` | Planned: `F00-T14, T26, T36, T50, T51` |
| **FLOW-BR-03** | Chỉ vai trò đúng thẩm quyền và đúng phạm vi chuyến được thao tác | `RG-10`, `R04` | APPROVED | Tất cả vai trò | Đã xác thực `CasmsPrincipal` | Role + Authority + `cruise_id` scope | Audit actor | `@PreAuthorize` + scope query (`coordinator`, `assignedShip`, `mayConfigurePrograms`) | Ẩn/khóa thao tác ngoài phạm vi, báo rõ lý do | `Cruise`, `CruiseStaff`, `CruiseWorkHandoff` | `403 FORBIDDEN` | Planned: `F00-T53, T54` |
| **FLOW-BR-04** | Bỏ xác nhận lần 2 bắt buộc của `SHIP_MANAGER` sau HR trên luồng chuẩn | Owner FLOW-00 §5, §15.3 | APPROVED | `HR_MANAGER` → `CRUISE_MANAGER` | `ship_review_fingerprint` vẫn hợp lệ | `HR_SUBMITTED` cho phép `CRM` gọi `PLANNER_CONFIRMED` | Chuyển thẳng `HR_SUBMITTED → PLANNER_CONFIRMED` | `StaffingWorkflowService.transitionV2()`, `ready()` | Ẩn bước SM lần 2 với luồng mới; giữ đọc lịch sử `SHIP_CONFIRMED` | `StaffingRequest` | Nếu `ship_review_fingerprint` cũ → `409 STAFFING_SHIP_REVIEW_STALE` | Planned: `F00-T04, T05, T49` |
| **PKG-BR-01** | Chọn gói dự kiến (Preliminary Intent) không đòi hỏi đủ điều kiện thương mại cuối | Owner FLOW-00 §7.2 | APPROVED (`OQ-03` chốt model) | `CRUISE_MANAGER` | Chuyến đã có `ship_id` | Template version `PUBLISHED` khớp `source_ship_id` | Lưu danh sách `template_version_id` dự kiến | `CruisePackageIntentService` *(đề xuất)* | Chọn gói mẫu dự kiến ngay ở Stage A | `FarePackageTemplateVersion`, `CruisePackageIntent` | `422 TEMPLATE_NOT_PUBLISHED` | Planned: `F00-T07` |
| **PKG-BR-02** | So sánh `RequiredServices` từ gói dự kiến với `PlannedServices` thực tế | Owner FLOW-00 §8.1 | APPROVED (`OQ-01` chốt loại benefit) | `ACTIVITY_SERVICE_MANAGER` | Đã có gói dự kiến | Tập `service_id` duy nhất theo `UUID` (không so tên) | Trả `required`, `planned`, `missing`, `invalid` | `PackageCoverageService` *(đề xuất)* | Hiển thị bảng Coverage kèm badge nguồn gói | `FarePackageBenefit`, `CruisePlannedService` | Trả trạng thái lỗi từng dòng | Planned: `F00-T08` |
| **PKG-BR-03** | ASM bổ sung dịch vụ còn thiếu theo lô (batch) | Owner FLOW-00 §8.2 | APPROVED | `ACTIVITY_SERVICE_MANAGER` | `mayConfigurePrograms = true` | `expectedRevision`, danh sách `serviceIds` hợp lệ & `ACTIVE` | Tạo bản ghi `CruisePlannedService` không trùng | `POST /cruises/{id}/package-coverage/supplement` *(đề xuất)* | Chọn nhiều / "Bổ sung tất cả dịch vụ còn thiếu" (trên toàn tập hợp lệ) | `CruisePlannedService` | Idempotent / chống trùng, báo lỗi từng dòng | Planned: `F00-T10, T11, T12` |
| **PKG-BR-04** | Dịch vụ xuất hiện ở nhiều gói không được tạo trùng kế hoạch hay trùng định biên | Owner FLOW-00 §8.1 | APPROVED | System / ASM | Nhiều gói chung 1 `service_id` | `UNIQUE(cruise_id, service_id)` trên bảng kế hoạch | 1 bản ghi kế hoạch + mảng `sourcePackageIds` truy vết | Unique constraint + `ON CONFLICT DO NOTHING` | Gộp 1 dòng dịch vụ, liệt kê nhiều chip tên gói nguồn | `CruisePlannedService` | Không nhân đôi `requiredStaffCount` | Planned: `F00-T09` |
| **PKG-BR-05** | Thiếu dịch vụ bắt buộc của gói chặn hoàn tất ASM (`G02`) | Owner FLOW-00 §8.7 | APPROVED | `ACTIVITY_SERVICE_MANAGER` | ASM bấm `COMPLETE` | `MissingServices.isEmpty()` và không có `invalid` | Cho phép qua `G02` | `CruiseWorkHandoffService.asmIssues()` | Hiển thị blocker cụ thể + nút chuyển tới Coverage | `CruisePlannedService`, `FarePackageBenefit` | `422 ITINERARY_PROGRAMS_INCOMPLETE` | Planned: `F00-T14` |
| **PKG-BR-06** | Bỏ thao tác link kỹ thuật thủ công nhưng bảo toàn toàn vẹn `DepartureFarePackageBenefit` | Owner FLOW-00 §8.3 | APPROVED (`OQ-04` chốt đa occurrence) | System / ASM | Offer + planned service/occurrence tồn tại | Tự động tạo/tái sử dụng binding khi duy nhất; hỏi người dùng khi mơ hồ | Không mất `usage_limit`, `inclusion`, `entitlement` | Auto-bind trong `CruisePackageService` | Ẩn form gắn kỹ thuật lặp lại; chỉ mở chọn khi có nhiều occurrence | `DepartureFarePackageBenefit` | Không tự chọn bừa occurrence đầu tiên | Planned: `F00-T13, T61` |
| **SL-BR-01** | ASM chỉ đề xuất ở mức **boong (Deck)** | Owner FLOW-00 §9.1 | APPROVED | `ACTIVITY_SERVICE_MANAGER` | Tàu đã có `Deck` | `deck.ship_id == cruise.ship_id`, `service.status == ACTIVE` | Lưu `CruiseServiceLocationRequest` (không cấp quyền POS) | `CruiseServiceLocationService.proposeBatch()` *(đề xuất)* | Batch workspace chọn boong inline / bulk | `CruiseServiceLocationRequest`, `Deck` | Báo lỗi cấp dòng | Planned: `F00-T19, T20, T21` |
| **SL-BR-02** | Ship Manager sở hữu bố trí **khu vực vật lý** | Owner FLOW-00 §9.1, §10.1 | APPROVED | `SHIP_MANAGER` | ASM hoàn tất (`PENDING_SHIP_REVIEW`) | Khu vực thuộc `ShipModel READY` của đúng tàu, `area_usage='SERVICE'` (`UX-06`) | Lưu `StaffingServicePlacement` & đồng bộ đề xuất boong | `StaffingWorkflowService.placeV2()` | Chọn khu vực vật lý trong `StaffingV2` | `ShipModelObject`, `StaffingServicePlacement` | `409 STAFFING_AREA_OUT_OF_SCOPE` | Planned: `F00-T25` |
| **POS-BR-01** | Cấu hình vị trí POS vật lý bền vững theo tàu | Owner FLOW-00 §10.2 | APPROVED (`OQ-08` làm rõ) | `SHIP_MANAGER` | `ShipModel READY` | `PosTerminal.ship_id == area.ship_id`, `PosTerminal.area_object_id` | Tồn tại xuyên suốt các chuyến của tàu | `PosTerminal`, `PosTerminalArea`, `PosService` | Hiển thị rõ cấu hình bền vững của tàu vs sử dụng theo chuyến | `PosTerminal`, `PosTerminalArea` | Không tạo POS trùng theo chuyến | Planned: `F00-T22` |
| **POS-BR-02** | Tái sử dụng cấu hình POS hợp lệ sẵn có | Owner FLOW-00 §10.3 Case A | APPROVED | `SHIP_MANAGER` | Khu vực đã có POS enabled + `SERVICE_READ` | Kiểm tra `StaffingAreaPos` | Tự gợi ý/chọn POS sẵn có mà không bắt cấu hình lại | `StaffingWorkflowService.reviewDetails()` | Badge "POS sẵn sàng — tái sử dụng" | `StaffingAreaPos`, `PosTerminal` | Nếu POS disabled → chuyển Case B | Planned: `F00-T22` |
| **POS-BR-03** | Di dời vị trí vật lý POS đòi hỏi thao tác thủ công có thẩm quyền + audit | Owner FLOW-00 §10.3 Case C | APPROVED | `SHIP_MANAGER` | Có quyền quản trị POS | Kiểm tra ảnh hưởng chuyến đang mở bán/chạy | Cập nhật `PosTerminal.area_object_id` + ghi `audit_log` | `PosService.relocateTerminal()` *(đề xuất)* | Modal xác nhận di dời kèm cảnh báo ảnh hưởng | `PosTerminal`, `AuditLog` | Không tự ý đổi `area_object_id` ngầm | Planned: `F00-T24` |
| **POS-BR-04** | Thiếu bố trí khu vực hoặc POS bắt buộc chặn hoàn tất Ship Manager (`G04`) | Owner FLOW-00 §10.5 | APPROVED (`OQ-07` chốt ngoại lệ) | `SHIP_MANAGER` | `PENDING_SHIP_REVIEW` | Mọi dịch vụ onboard bắt buộc đều có `area_id` + POS hợp lệ | Lưu `ship_review_fingerprint` → `SENT_TO_HR` | `StaffingWorkflowService.validShipPlanFingerprint()` | Nút xác nhận chỉ mở khi `shipPlanReady = true` | `StaffingActiveArea`, `StaffingServicePlacement` | `409 STAFFING_SHIP_PLAN_INCOMPLETE` | Planned: `F00-T26` |
| **SW-BR-01** | Khung giờ vận hành hợp lệ theo thời gian chuyến, cảng, giờ hoạt động dịch vụ | `ServiceScheduleManagementService`, `R07` | APPROVED | `ACTIVITY_SERVICE_MANAGER` | Chuyến có `departure`/`return` | `endsAt > startsAt`, nằm trong chuyến/cảng & `ServiceOperatingHours` | Lưu khung giờ hợp lệ | `ServiceScheduleManagementService.configure()` | Cảnh báo ngay bên cạnh field 24h | `ServiceSchedule`, `ServiceOperatingHours` | `422` lỗi chi tiết | Planned: `F00-T45, T46` |
| **SW-BR-02** | Tách biệt khung giờ vận hành (operational window) và slot đặt chỗ khách (reservation slot) | Owner FLOW-00 §11.1 | APPROVED (`OQ-09` chốt schema) | `ASM` / `HR` | Dịch vụ có nhu cầu phục vụ | Nhiều slot đặt chỗ cùng dùng 1 nhóm vận hành không bị nhân đôi định biên | Tính nhu cầu trên khung vận hành | `OperationalWindow` / `ServiceSchedule` phân loại | Timeline phân biệt khung vận hành & slot đặt chỗ | `ServiceSchedule` / bảng mới | Không nhân đôi `requiredStaffCount` | Planned: `F00-T33` |
| **SW-BR-03** | Tính nhu cầu nhân sự đồng thời theo khoảng `[start, end)` thực tế | Owner FLOW-00 §11.4–11.5 | APPROVED | System / `ASM` / `HR` | Có khung dịch vụ, hoạt động, tour | Sweep-line trên các mốc `startsAt`/`endsAt` nửa mở `[start, end)` | Trả `peakDemand`, `shortageIntervals`, `unknownAvailability` | `StaffingDemandCalculator` *(đề xuất)* | Hiển thị đỉnh nhu cầu, khoảng thiếu người & cảnh báo Unknown | `CruiseStaffWorkWindow` | Không hiển thị `thiếu = 0` khi availability chưa biết | Planned: `F00-T27, T32, T34` |
| **SW-BR-04** | Dịch vụ walk-in có thể có khung giờ vận hành và nhu cầu nhân sự | Owner FLOW-00 §8.5, §11.1 | APPROVED (`OQ-02`) | `ASM` / `HR` | `service.requires_schedule = false` | Cho phép tạo khung vận hành mà không tạo slot đặt chỗ khách | Xuất hiện ở Ship Placement & HR Staffing | `CruisePlannedService` + Operational Window | Hỗ trợ định biên cho walk-in | `Service`, `CruisePlannedService` | Không báo lỗi "not configured for scheduled reservations" | Planned: `F00-T15` |
| **HR-BR-01** | Ưu tiên phân công người điều hành vận hành chuyến ở đầu workspace HR | Owner FLOW-00 §14.1 | APPROVED (`OQ-14`) | `HR_MANAGER` | `SENT_TO_HR` | Bắt buộc có điều hành chuyến hợp lệ tại cổng `G05` trước khi nộp `HR_SUBMITTED` | Lưu phân công điều hành chuyến | `StaffingWorkflowService` (`G05`) | Section 1 nổi bật đầu màn hình HR | `CruiseStaff` | Chặn `HR_SUBMITTED` nếu thiếu | Planned: `F00-T35` |
| **HR-BR-02** | Tách biệt Thuyền trưởng (`CAPTAIN`) và điều hành vận hành dịch vụ trên tàu | Owner FLOW-00 §14.2 | APPROVED (`OQ-05`) | `HR_MANAGER` | `CruiseStaff` | Không lấy `CAPTAIN` làm mặc định điều hành dịch vụ; không cấp quyền global `OPERATIONS_MANAGER` | Hai vị trí tách bạch rõ trong `CruiseStaff` | `CruiseStaffService` + `StaffingWorkflowService` | Hai mục tách biệt rõ nhãn tiếng Việt | `CruiseStaff` | Từ chối gán chéo mặc định | Planned: `F00-T35` |
| **HR-BR-03** | Nhân viên đủ điều kiện được phục vụ nhiều khung giờ không chồng lấn | Owner FLOW-00 §14.4 | APPROVED | `HR_MANAGER` | `ONBOARD_STAFF` active, thuộc chuyến | Không giao nhau `[s1, e1) ∩ [s2, e2) = ∅` | Giữ nguyên ca cũ khi gán ca mới không trùng | `CruiseStaffWorkService` (bỏ `endService()` tự động hủy ca cũ) | Cho phép chọn cùng nhân viên cho 2 khung giờ tách rời | `CruiseStaffDuty` / `StaffWindowAssignment` | Không ghi đè ca không trùng | Planned: `F00-T28` |
| **HR-BR-04** | Chặn mọi phân công trùng giờ (dịch vụ, hoạt động, tour, chéo chuyến, đồng thời) | Owner FLOW-00 §14.4 | APPROVED | `HR_MANAGER` | Khóa bản ghi `User` (`FOR UPDATE`) | Kiểm tra chồng lấn nửa mở `[start, end)` trên mọi loại ca + cross-cruise | Đảm bảo nhất quán dưới concurrent mutation | `requireNoOverlap()` + `SELECT ... FOR UPDATE` | Hiển thị trạng thái `Trùng lịch (HH:mm–HH:mm)` | `CruiseStaffDutyWindow` | `409 STAFF_WORK_TIME_CONFLICT` | Planned: `F00-T29, T30, T31, T38` |
| **HR-BR-05** | Phải phủ đủ nhân sự thực tế cho từng khung dịch vụ, hoạt động, tour trước khi hoàn tất (`G06`) | Owner FLOW-00 §14.5 | APPROVED | `HR_MANAGER` | `SENT_TO_HR` | Đủ số lượng + đúng năng lực cho từng khung (không chỉ đếm tổng người) | Chuyển `HR_SUBMITTED` trực tiếp sang CRM | `StaffingWorkflowService.needsCovered()` nâng cấp theo window | Thanh tiến độ từng dịch vụ/ca + danh sách thiếu | `StaffWindowAssignment`, `CruiseStaffDutyWindow` | `409 STAFFING_CREW_SHORTAGE` | Planned: `F00-T36` |
| **CRM-BR-01** | CRM rà soát bằng chứng hợp lệ từ đủ 3 vai trò (ASM, Ship, HR) trước khi trình duyệt (`G07`) | Owner FLOW-00 §16 | APPROVED | `CRUISE_MANAGER` | `HR_SUBMITTED` | `ASM COMPLETED`, `ship_review_fingerprint` hiện hành, `HR` phủ đủ, gói thương mại & điều khoản bán hợp lệ | Chuyển `PLANNER_CONFIRMED` + `CruisePlanReview=SUBMITTED` | `CruiseMainflowService.transition(SUBMIT)` + `StaffingWorkflowService` | Final Planning Review Workspace tóm tắt trước, chi tiết theo yêu cầu | `CruisePlanReview`, `StaffingRequest` | `422 PLAN_INCOMPLETE` / `409 STALE` | Planned: `F00-T50` |
| **OPS-BR-01** | OPS phê duyệt hồ sơ đầy đủ phiên bản hiện tại do CRM trình (`G08`) | Owner FLOW-00 §17, `RG-04` | APPROVED (`OQ-11`) | `OPERATIONS_MANAGER` | `SUBMITTED` + `PLANNER_CONFIRMED` | Khớp `expectedRevision`, `fingerprint`, maker-checker | `APPROVED` + `OPS_APPROVED` (tách biệt `SET_READY` và `openForSale`) | `CruiseMainflowService.transition(APPROVE)` | Một thao tác duyệt mạch lạc + cảnh báo nếu stale | `CruisePlanReview`, `StaffingRequest`, `DepartureFarePackagePrice` | `409 PLAN_SNAPSHOT_STALE` / `403 SELF_APPROVAL_FORBIDDEN` | Planned: `F00-T51, T52, T55, T63` |
| **DATA-BR-01** | Thay đổi nguồn/tàu/gói/khung giờ làm mất hiệu lực các bằng chứng hạ nguồn bị ảnh hưởng | `R06`, Owner FLOW-00 §18 | APPROVED | System / BE | Có thay đổi ship, gói, hoặc khung giờ | So sánh `fingerprint` / phụ thuộc bị tác động | Vô hiệu hóa phần bị ảnh hưởng + thông báo đúng vai trò | `CruiseImpactAssessmentService`, `validShipPlanFingerprint()` | Banner "Dữ liệu đã thay đổi — cần kiểm tra lại" | `StaffingRequest`, `CruisePlanReview` | Không cho duyệt bằng chứng cũ | Planned: `F00-T37, T57` |
| **DATA-BR-02** | Bảo toàn công việc hợp lệ không bị ảnh hưởng khi trả hồ sơ có mục tiêu | Owner FLOW-00 §18 | APPROVED (`OQ-12`) | System / BE | Thực hiện thao tác `RETURN` | Chỉ thu hồi/đánh dấu stale phần phụ thuộc mục bị trả | Giữ nguyên phân công hợp lệ ở dịch vụ/khu vực khác | Thay thế `clearSyncedAssignmentsOnReturn()` xóa trắng toàn bộ | Hiển thị rõ mục bị trả vs mục đã giữ nguyên | `StaffingNeedAssignment`, `StaffingServiceAssignment` | Không mất dữ liệu vô cớ | Planned: `F00-T56` |
| **UX-BR-01** | Mọi danh sách đa bản ghi trong luồng đều hỗ trợ phân trang, tìm kiếm, lọc | Owner FLOW-00 §19 | APPROVED | FE + BE | Danh sách > 1 trang | Server-side pagination cho dữ liệu lớn; giữ selection/draft khi đổi trang | Tải ổn định với 1, 10, 50, 100+ bản ghi | Query `page`, `size`, `keyword` chuẩn hóa | `DataTable` + phân trang OceVie + rõ phạm vi chọn trang/toàn tập | Các endpoint inbox/list | Không mất bản nháp khi chuyển trang | Planned: `F00-T18, T41, T42, T43, T47` |
| **UX-BR-02** | Tên thật nhân viên (`Employee.full_name`) là danh tính hiển thị chính | Owner FLOW-00 §14.6 | APPROVED (`OQ-13`) | BE + FE | Join `User` → `Employee` | Primary = `fullName`; secondary = role/position; fallback trung thực khi thiếu hồ sơ | Không dùng Gmail/code làm tên chính | Join `Employee` trên `CruiseStaffService`, `StaffingWorkflowService`, `CruiseStaffWorkService` | Hiển thị `Nguyễn Văn A` + mã/email phụ khi cần phân biệt | `Employee.full_name`, `User` | Fallback `"Chưa cập nhật họ tên (email)"`, không bịa tên | Planned: `F00-T39, T40` |
| **UX-BR-03** | Chuẩn hóa hiển thị và nhập giờ 24h `HH:mm` toàn bộ WebAdmin | Owner FLOW-00 §12 | APPROVED | FE | Mọi input/display thời gian | `hourCycle: 'h23'`, không `AM/PM/SA/CH`, giữ `Instant` & timezone | Hiển thị nhất quán `00:00`..`23:59`, rõ qua đêm `22:00–02:00 (+1 ngày)` | Giữ nguyên `Instant` & `PortTimeZoneHelper` | Thay thế native `type="time"`/`datetime-local` bằng OceVie 24h control | `journey-time.ts` + 44 tệp WebAdmin | Báo lỗi rõ khi giờ không hợp lệ/DST | Planned: `F00-T44, T45, T46` |
| **UX-BR-04** | Loại bỏ form lặp vô hạn & nút gửi rời từng bản ghi | Owner FLOW-00 §9.2, §13, §14.7 | APPROVED | FE | Màn hình SL, Package, HR | Compact `DataTable` + inline/bulk edit + Drawer chi tiết | Giảm thao tác lặp & cuộn trang | Hỗ trợ batch API | `ServiceLocationRequests`, `PlanPackageSelection`, `StaffingV2` | Draft state bảo vệ unsaved guard | Lỗi ánh xạ chính xác từng dòng | Planned: `F00-T19, T47, T48` |

---

## F. Completion Gate Matrix (Ma trận Cổng Hoàn tất `G01–G08`)

| Cổng | Chặng & Actor | Đầu vào bắt buộc | Điều kiện hoàn tất (TO-BE) | Kiểm tra hiện có (AS-IS) | Kiểm tra còn thiếu | Kiểm tra đặt sai chặng (AS-IS) | Phụ thuộc vòng | Endpoint & Service hiện tại | Điều chỉnh đề xuất | Pha |
|---|---|---|---|---|---|---|---|---|---|---|
| **G01** | Stage A (`CRM`) | `Cruise(DRAFT)`, `ship_id`, `source_version_id`/itinerary, `operating_budget_vnd`, **Preliminary Package Intent** | Có lịch trình hợp lệ, tàu hợp lệ, ngân sách `> 0`, có ít nhất 1 gói dự kiến (nếu chuyến bán gói) | `submit()` kiểm tra `coordinator`, `scheduleRevision`, `operating_budget_vnd`, không trùng open request | Chưa kiểm tra Preliminary Package Intent; chưa tách rõ khởi tạo chuyến với `StaffingRequest` | `PlanPackageSelection.save()` đang đòi giá/binding/POS hoàn tất ngay lúc chọn gói | `CD-01` | `POST /cruises/{id}/staffing-requests` (`StaffingWorkflowService.submit()`) | Cho phép lưu `CruisePackageIntent` (từ published template versions) làm đầu vào hợp lệ cho `G01` | `FLOW-01` |
| **G02** | Stage B1 (`ASM`) | `CruisePackageIntent` + `FarePackageBenefit` | `MissingServices = RequiredServices - PlannedServices = ∅`, không có dịch vụ `INACTIVE`, không trùng lặp | `asmIssues()` chỉ kiểm tra `DepartureFarePackage` (nếu đã tạo) với `s.requires_schedule = true` | Thiếu kiểm tra từ `CruisePackageIntent`; bỏ sót dịch vụ walk-in (`requires_schedule = false`) | Đang phụ thuộc `DepartureFarePackage` đã tạo thay vì intent của CRM | `CD-01`, `CD-05` | `CruiseWorkHandoffService.asmIssues()` | Bổ sung `PackageCoverageService` kiểm tra `RequiredServices ⊆ PlannedServices` cho cả scheduled & walk-in | `FLOW-01` |
| **G03** | Stage B2 (`ASM`) | `CruisePlannedService`, `ServiceSchedule`/Operational Windows, `OnboardActivity`, `ShoreExcursion`, `CruiseServiceLocationRequest` | Mọi dịch vụ onboard có đề xuất boong hợp lệ; mọi khung giờ vận hành & định biên hợp lệ; hoạt động/tour hợp lệ (`ItineraryProgramPolicy`); revision hiện hành | `CruiseWorkHandoffService.respond(ASM, COMPLETE)` kiểm tra `programPolicy.issues()` & `ServiceSchedule` | Chưa kiểm tra đủ đề xuất boong cho mọi dịch vụ onboard; chưa cho walk-in có khung vận hành | `asmIssues()` L334 & `ServiceScheduleManagementService` L186 ép nhập `location` văn bản trước khi Ship Manager chọn khu vực | `CD-02`, `CD-05` | `POST /cruises/{id}/handoffs/ASM/COMPLETE` (`CruiseWorkHandoffService.respond()`) | Bỏ ép nhập `location` vật lý ở Stage B; kiểm tra đủ đề xuất boong + khung giờ vận hành + định biên | `FLOW-02`, `FLOW-04` |
| **G04** | Stage C (`SHM`) | `StaffingRequest(PENDING_SHIP_REVIEW)`, `CruiseServiceLocationRequest`, `ShipModel(READY)`, `PosTerminal` | `ASM` đã hoàn tất; mọi dịch vụ onboard có `area_id` hợp lệ (`SERVICE`, đúng tàu/model); mọi khu vực áp dụng có `PosTerminal` bật + `SERVICE_READ` & quyền dịch vụ; không còn blocker | `StaffingWorkflowService.validShipPlanFingerprint()` & `transitionV2(SHIP_CHECKED)` đã kiểm tra `ShipModel`, `StaffingActiveArea`, `StaffingAreaPos`, `StaffingV2ServicePlacement` | Chưa phủ dịch vụ walk-in trong `StaffingPlannedOnboardService`; `ServiceLocationInboxPage` còn tách rời | Tồn tại 2 nơi xác nhận (`CruiseServiceLocationService.review` và `StaffingWorkflowService.placeV2`) | `CD-03`, `CD-05`, `CD-06` | `POST /cruises/staffing-requests/{id}/SHIP_CHECKED` (`StaffingWorkflowService.transitionV2()`) | Hợp nhất xác nhận đề xuất boong vào `placeV2()`; mở rộng `StaffingPlannedOnboardService` cho walk-in; giữ chuyển thẳng `SENT_TO_HR` | `FLOW-03` |
| **G05** | Stage D1 (`HR`) | `StaffingRequest(SENT_TO_HR)`, danh sách `Employee`/`User` đủ điều kiện | Đã gán người điều hành vận hành chuyến (tách biệt `CAPTAIN`) và các vị trí vận hành bắt buộc theo quy định được duyệt | Hiện chỉ kiểm tra `StaffingNeed` do Ship Manager thêm tay | Chưa có cổng kiểm tra riêng cho vị trí điều hành vận hành chuyến tách biệt `CAPTAIN` | — | `CD-03` (`OQ-05`) | `StaffingWorkflowService.transitionV2(HR_SUBMITTED)` | Bổ sung kiểm tra điều hành vận hành chuyến hợp lệ tại `G05` (sau khi chốt `OQ-05`) | `FLOW-06` |
| **G06** | Stage D2 (`HR`) | Khung giờ dịch vụ, hoạt động, tour; danh sách nhân viên active & năng lực | Phủ đủ nhân sự thực tế cho từng khung giờ dịch vụ, hoạt động, tour; đúng năng lực; không trùng giờ `[start, end)` nội chuyến & chéo chuyến | `needsCovered()` kiểm tra `readServiceNeeds` (`MAX(required_staff_count)`), `readNeeds`, `activitiesCovered` | Chưa kiểm tra phủ từng khung giờ dịch vụ riêng biệt; chưa cho phép 1 nhân viên làm nhiều dịch vụ không trùng giờ | Đang bắt `HR_SUBMITTED` phải đi qua `SHIP_CONFIRMED` trước khi tới CRM | `FLOW-BR-04` | `POST /cruises/staffing-requests/{id}/HR_SUBMITTED` (`StaffingWorkflowService.transitionV2()`) | Nâng cấp `needsCovered()` theo từng operational window; chuyển `HR_SUBMITTED` thẳng sang hộp thư CRM | `FLOW-04`, `FLOW-06` |
| **G07** | Stage E (`CRM`) | Hồ sơ hoàn tất từ ASM, Ship, HR + Gói thương mại & Giá (`DepartureFarePackage`) + `DepartureSaleTerms` | ASM `COMPLETED`, `ship_review_fingerprint` hợp lệ, HR phủ đủ (`HR_SUBMITTED`), gói thương mại & điều khoản bán đủ điều kiện, không có blocker chương trình/cảng | `StaffingWorkflowService.transitionV2(PLANNER_CONFIRMED)` & `CruiseMainflowService.transition(SUBMIT)` chạy tách rời | `PLANNER_CONFIRMED` hiện yêu cầu `SHIP_CONFIRMED`; `CruiseMainflowService.SUBMIT` chưa kiểm tra `StaffingRequest` đã hoàn tất HR | Bắt buộc `SHIP_CONFIRMED` thừa (L1066, L1084–1087); tách đôi thao tác trình duyệt | `CD-04` | `POST .../PLANNER_CONFIRMED` & `POST /cruises/{id}/plan-review/SUBMIT` | Cho phép CRM rà soát & trình duyệt trực tiếp từ `HR_SUBMITTED` (kiểm tra `validShipPlanFingerprint` + `needsCovered` + gói thương mại) | `FLOW-07` |
| **G08** | Stage F (`OPS`) | Hồ sơ `SUBMITTED` + `PLANNER_CONFIRMED` phiên bản hiện tại | Khớp `expectedRevision` & `fingerprint`, maker-checker hợp lệ, mọi cổng `G01–G07` vẫn còn hiệu lực (không stale) | `CruiseMainflowService.transition(APPROVE)` & `StaffingWorkflowService.transitionV2(OPS_APPROVED)` tách rời | Không có giao dịch đồng bộ 1 quyết định duyệt cho cùng phiên bản hồ sơ | OPS phải duyệt 2 lần tách biệt; `StaffingWorkflowService.ready()` L1387 vẫn đòi `ship_confirmed_by IS NOT NULL` | `CD-04` (`OQ-11`) | `POST /cruises/{id}/plan-review/APPROVE` & `POST .../OPS_APPROVED` | Điều phối nguyên tử 1 quyết định duyệt cuối của OPS cho cả Plan & Staffing (giữ tách biệt `SET_READY` và `openForSale`) | `FLOW-08` |

---

## G. State Transition Matrix (Ma trận Chuyển Trạng thái & Tương thích Lịch sử)

### G.1 So sánh Legacy, V2 hiện tại và TO-BE

| Đường đi | Chuỗi trạng thái `StaffingRequest.status` | Nhận xét & Tương thích DB |
|---|---|---|
| **LEGACY** (`workflow_version='LEGACY'`) | `SENT_TO_HR → HR_SUBMITTED → SHIP_CONFIRMED → (HR_APPROVED \| PLANNER_CONFIRMED) → OPS_APPROVED` | **Giữ nguyên read-only/tương thích ngược** cho dữ liệu cũ; không migrate hàng loạt. |
| **V2 hiện tại** (`workflow_version='V2'`, AS-IS) | `PENDING_ASM → PENDING_SHIP_REVIEW → SENT_TO_HR → HR_SUBMITTED → SHIP_CONFIRMED → PLANNER_CONFIRMED → OPS_APPROVED` *(có nhánh phụ `SHIP_REVIEWED → SEND_TO_HR`)* | Đang ép bước thừa `HR_SUBMITTED → SHIP_CONFIRMED` trong Java (`StaffingWorkflowService.java` L1065–1066, L1084–1087, L1387–1393). |
| **TO-BE đề xuất** (`workflow_version='V2'` nâng cấp có tương thích hoặc `'V3'`) | `PENDING_ASM → PENDING_SHIP_REVIEW → SENT_TO_HR → HR_SUBMITTED → PLANNER_CONFIRMED → OPS_APPROVED` | **Phát hiện quan trọng:** Constraint DB `staffing_request_ops_approval_check` (`V1__initial_schema.sql` L8775–8779) cho `V2` **đã chỉ yêu cầu** `ship_reviewed_by`, `dispatched_by`, `hr_submitted_by`, `planner_confirmed_by`, `ops_approved_by`, `staffing_approved_revision = revision` — **không đòi `ship_confirmed_by`**. |

### G.2 Ma trận chuyển trạng thái chi tiết (TO-BE)

| Từ trạng thái | Action | Vai trò | Điều kiện (Guard) | Sang trạng thái | Xử lý dữ liệu & Tương thích lịch sử |
|---|---|---|---|---|---|
| *(Mới)* | `submit()` | `CRM` | `G01` PASS (`budget > 0`, `intent` hợp lệ) | `PENDING_ASM` *(hoặc `PENDING_SHIP_REVIEW` nếu ASM đã xong & hợp lệ)* | Tạo `StaffingRequest` + đảm bảo `CruiseWorkHandoff(ASM)` |
| `PENDING_ASM` | `HANDOFF ASM COMPLETE` | `ASM` | `G02` + `G03` PASS (`asmIssues().isEmpty()`) | `PENDING_SHIP_REVIEW` | Ghi `StaffingDecision(ASM_COMPLETED)`, thông báo `SHIP_MANAGER` (hoặc `HR` bootstrap nếu thiếu SM) |
| `PENDING_SHIP_REVIEW` | `SHIP_CHECKED` | `SHM` | `G04` PASS (`validShipPlanFingerprint != null`) | `SENT_TO_HR` | Lưu `ship_review_fingerprint`, `ship_reviewed_by`, `dispatched_by`, thông báo `HR_MANAGER` |
| `PENDING_SHIP_REVIEW` | `SHIP_RETURN_ASM` | `SHM` | Có `comment` lý do | `PENDING_ASM` | Mở lại `CruiseWorkHandoff(ASM)`, xóa `ship_review_fingerprint` |
| `SENT_TO_HR` | `HR_SUBMITTED` | `HR` | `G05` + `G06` PASS, `requireCurrentShipPlan` | `HR_SUBMITTED` | Lưu `hr_submitted_by`, **thông báo trực tiếp `CRM`** (không gửi `SHIP_MANAGER` lần 2) |
| `SENT_TO_HR` | `HR_RETURN_SHIP` | `HR` | Có `comment` lý do | `PENDING_SHIP_REVIEW` | Trả Ship Manager; **chỉ thu hồi phân công liên quan khu vực bị lỗi** (`DATA-BR-02`) |
| `SENT_TO_HR` | `HR_RETURN_ASM` *(mới)* | `HR` | Có `comment` lý do (ví dụ chồng giờ dịch vụ) | `PENDING_ASM` | Mở lại `CruiseWorkHandoff(ASM)`; bảo toàn các phân công/đặt chỗ không bị ảnh hưởng |
| `HR_SUBMITTED` | `PLANNER_CONFIRMED` | `CRM` | `G07` PASS, `requireCurrentShipPlan`, `needsCovered` | `PLANNER_CONFIRMED` | Lưu `planner_confirmed_by`; đồng bộ trình `CruisePlanReview.SUBMIT` |
| `HR_SUBMITTED` | `CRM_RETURN_HR` | `CRM` | Có `comment` lý do | `SENT_TO_HR` | Xóa `hr_submitted_by`, giữ nguyên `ship_review_fingerprint` & các phân công hợp lệ |
| `HR_SUBMITTED` | `CRM_RETURN_SHIP` | `CRM` | Có `comment` lý do | `PENDING_SHIP_REVIEW` | Xóa `ship_review_fingerprint`, thu hồi có mục tiêu |
| `SHIP_CONFIRMED` *(lịch sử)* | `PLANNER_CONFIRMED` / `CRM_RETURN_HR` | `CRM` | Giữ tương thích cho request cũ đang nằm ở `SHIP_CONFIRMED` | `PLANNER_CONFIRMED` / `SENT_TO_HR` | **Không xóa trạng thái `SHIP_CONFIRMED` khỏi enum/constraint/lịch sử** (`F00-T05`) |
| `PLANNER_CONFIRMED` | `OPS_APPROVED` | `OPS` | `G08` PASS, maker-checker, `requireCurrentShipPlan`, `needsCovered` | `OPS_APPROVED` | Lưu `ops_approved_by`, `staffing_approved_revision = revision`; đồng bộ `CruisePlanReview.APPROVED` |
| `PLANNER_CONFIRMED` | `OPS_RETURN_CRM` | `OPS` | Có `comment` lý do | `HR_SUBMITTED` *(hoặc `SHIP_CONFIRMED` nếu bản lịch sử có `ship_confirmed_by != null`)* | Xóa `planner_confirmed_by`; mở lại chỉnh sửa theo nhánh `REQUEST_REVISION` |

---

## H. Data Ownership Matrix (Ma trận Sở hữu Dữ liệu)

| Nhóm dữ liệu | Thực thể / Bảng / View chính | Vai trò sở hữu (Write) | Vai trò đọc (Read) | Phạm vi tồn tại (Scope) | Quy tắc bất biến & Vô hiệu hóa |
|---|---|---|---|---|---|
| **1. Template data (MF2)** | `Trip`, `TripScheduleVersion`, `TripDay`, `TripStop` | `CRUISE_MANAGER` (trước `FINALIZED`) | CRM, ASM, OPS | Toàn hệ thống (tái sử dụng nhiều chuyến) | Phiên bản `FINALIZED` bất biến; chuyến chỉ đọc snapshot đã materialize. |
| **2. Catalog data** | `Service`, `OnboardActivity (catalog_entry=true)`, `ShoreExcursion (cruise_stop_id IS NULL)`, `Supplier`, `Port` | `ASM` / `ADMIN` theo phân quyền catalog | Tất cả vai trò lập kế hoạch | Toàn hệ thống | Không tự phá vỡ lịch trình/chuyến đã materialize khi sửa catalog (`F00-T58`). |
| **3. Package commercial data** | `FarePackageTemplate`, `FarePackageTemplateVersion`, `FarePackageBenefit`, `DepartureFarePackage`, `DepartureFarePackagePrice`, `DepartureFarePackageBenefit` | `ASM` (tạo/giá/binding), `OPS` (duyệt giá), `CRM` (chọn vào hồ sơ) | CRM, ASM, OPS, Booking (khi public) | Template: toàn hệ thống; Offer/Price: theo `cruise_id` | Bảo toàn `price_revision`, `currency`, `usage_limit`, `entitlement`, booking snapshot (`F00-T61`). |
| **4. Preliminary package intent *(mới)*** | `CruisePackageIntent` *(đề xuất)* | `CRUISE_MANAGER` | CRM, ASM, OPS | Theo `cruise_id` (`DRAFT`) | Chỉ tham chiếu `FarePackageTemplateVersion(PUBLISHED)` khớp tàu; đổi intent vô hiệu hóa kết quả `G02` của ASM. |
| **5. Planned operational services *(mới/mở rộng)*** | `CruisePlannedService` *(đề xuất)* + `StaffingPlannedOnboardService` | `ACTIVITY_SERVICE_MANAGER` | ASM, SHM, HR, CRM, OPS | Theo `cruise_id` | `UNIQUE(cruise_id, service_id)` — chống nhân đôi đa gói; hỗ trợ cả `requires_schedule = true` và `false` (walk-in). |
| **6. Persistent ship configuration (MF1)** | `Ship`, `ShipModel (READY)`, `Deck`, `Cabin`, `ShipModelObject`, `PosTerminal`, `PosTerminalArea`, `AreaServiceAssignment`, `PosAreaServicePermission` | `SHIP_MANAGER` / `ADMIN` (`UX-06` trên `DRAFT` model) | SHM, CRM, ASM (read-only deck), HR, OPS | Bền vững theo `ship_id` xuyên suốt các chuyến | Không tạo trùng POS theo chuyến; di dời `PosTerminal.area_object_id` đòi hỏi thao tác thủ công + audit. |
| **7. Cruise-specific placement** | `CruiseServiceLocationRequest` (deck proposal), `StaffingActiveArea`, `StaffingServicePlacement` | `ASM` (đề xuất boong), `SHIP_MANAGER` (chọn khu vực & POS sử dụng cho chuyến) | ASM, SHM, HR, CRM, OPS | Theo `cruise_id` / `request_id` | Đổi tàu hoặc thay đổi cấu hình khu vực/POS làm `ship_review_fingerprint` stale. |
| **8. Operational serving windows** | `ServiceSchedule` (mở rộng `window_kind` hoặc bảng con) | `ACTIVITY_SERVICE_MANAGER` | ASM, SHM, HR, CRM, OPS | Theo `cruise_id` | Định nghĩa khoảng `[starts_at, ends_at)` + `required_staff_count` cho cả scheduled & walk-in; thay đổi giờ re-validate phân công HR. |
| **9. Reservation slots** | `ServiceSchedule` (`RESERVATION` / `requires_schedule=true`), `ServiceRequest` | `ASM` (cấu hình), Passenger/POS (đặt chỗ MF4) | Khách, POS, ASM, OPS | Theo `cruise_id` | Khóa sửa/xóa nếu đã có `ServiceRequest` (`SERVICE_WINDOW_HAS_REQUESTS`, `F00-T62`); nhiều slot có thể dùng chung 1 nhóm nhân sự vận hành. |
| **10. Staffing demand** | `ServiceSchedule.required_staff_count`, `OnboardActivity.required_staff_count`, `ShoreExcursion.required_staff_count`, `StaffingNeed`, phép tính đồng thời | `ASM` (nhu cầu dịch vụ/hoạt động/tour), `SHIP_MANAGER` (vị trí khu vực bổ sung nếu có) | ASM, SHM, HR, CRM, OPS | Theo `cruise_id` / `request_id` | Tính bằng sweep-line `[start, end)` không cộng trùng đa gói hay nhân sự supplier. |
| **11. Employee assignments** | `CruiseStaff`, `CruiseStaffDuty`, `StaffingNeedAssignment`, `StaffingServiceAssignment`, `StaffWindowAssignment` *(đề xuất)*, `AreaStaffAssignment`, `StaffServiceAssignment` | `HR_MANAGER` | HR, SHM, CRM, OPS, `ONBOARD_STAFF` (chỉ của mình) | Theo `cruise_id` + khoảng thời gian `[start, end)` | Khóa `User FOR UPDATE`; cấm chồng lấn mọi loại ca + chéo chuyến; lưu `Employee.full_name` làm nguồn tên. |
| **12. Approval evidence** | `CruiseWorkHandoff`, `CruisePreparationEvent`, `StaffingRequest`, `StaffingDecision`, `CruisePlanReview`, `CruisePlanEvent`, `AuditLog` | Từng vai trò theo cổng `G01–G08` | Vai trò liên quan & kiểm toán | Theo `cruise_id` + `revision` | Bất biến (append-only cho event/decision/audit); khớp `expectedRevision` & `fingerprint`. |

---

## I. FE/BE API Contract Matrix (Ma trận Hợp đồng API)

| Endpoint thực tế / Đề xuất | Controller & Method | Request / Response chính | FE Consumer | BE Service | Quyền hạn | Revision / Concurrency | Vấn đề hiện tại (AS-IS) | Thay đổi đề xuất (TO-BE) & Tương thích ngược |
|---|---|---|---|---|---|---|---|---|
| `GET/PUT /cruises/{cruiseId}/package-intents` *(Đề xuất)* | `CruisePlanPackageSelectionController` *(mở rộng)* | Req: `{expectedRevision, templateVersionIds[]}` / Res: `{revision, intents[], eligibleTemplates[]}` | `PlanPackageSelection.tsx` (Stage A) | `CruisePlanPackageSelectionService` + `CruisePackageService.publishedShipTemplates()` | `CRUISE_MANAGER` + `CRUISE_UPDATE_DRAFT` | Optimistic `expectedRevision` | Chưa tồn tại; CRM bị chặn bởi `validPlanChoice()` | Bổ sung mới; giữ nguyên `/plan-packages` cho giai đoạn chốt thương mại cuối (100% backward compatible). |
| `GET/PUT /cruises/{cruiseId}/plan-packages` *(Hiện có)* | `CruiseMainflowController` | Req: `Write{expectedSelectionRevision, selections[]}` / Res: `View` | `PlanPackageSelection.tsx`, `plan-packages.ts` | `CruisePlanPackageSelectionService` | `CRUISE_MANAGER` + `CRUISE_UPDATE_DRAFT` | `expectedSelectionRevision` (`409 STALE_REVISION`) | Gọi `validPlanChoice()` gây `CD-01` ở Stage A | Giữ làm cổng chốt thương mại ở Stage E (`G07`); bổ sung phân trang/lọc danh sách offer. |
| `GET /cruises/{cruiseId}/package-coverage` & `POST .../supplement` *(Đề xuất)* | `CruiseScopedProgramsController` *(mở rộng)* | Req: `{expectedRevision, serviceIds[] \| mode:'ALL_ELIGIBLE'}` / Res: `{summary, items[], rowResults[]}` | `PackageCoverageWorkspace` *(mới trong `CruisePrograms.tsx`)* | `PackageCoverageService` *(mới)* | `ACTIVITY_SERVICE_MANAGER` + `TOUR_PACKAGE_MANAGE` | `expectedRevision` + idempotent `ON CONFLICT` | Chưa có API tính `MissingServices` và bổ sung batch | API mới hoàn toàn, hỗ trợ server-side pagination `page/size/keyword/status`. |
| `POST /cruises/{cruiseId}/handoffs/{group}/{action}` *(Hiện có)* | `CruiseWorkHandoffController` | Req: `{revision, text}` / Res: `Task` | `CruiseWorkHandoff.tsx` | `CruiseWorkHandoffService.respond()` | `ASM` (`TOUR_PACKAGE_MANAGE`) / `SHM` (`CRUISE_PREPARATION_READ`) | `revision` (`409 HANDOFF_CHANGED`) | `asmIssues()` bỏ sót walk-in & ép `location` vật lý | Cập nhật `asmIssues()` kiểm tra `G02` + `G03` (bao gồm walk-in, bỏ ép `location` vật lý onboard). |
| `GET /cruise/{cruiseId}/service-locations` & `options` *(Hiện có)* | `CruiseServiceLocationController` | `options`: `page, size, keyword` → `ServiceOptions`; `view`: `View` | `ServiceLocationRequests.tsx`, `ServiceLocationInboxPage.tsx` | `CruiseServiceLocationService` | `CRUISE_READ` + `TOUR_PACKAGE_MANAGE` / `CRUISE_PREPARATION_READ` | `revision` trên từng request | `view()` không phân trang bảng `requests`; chỉ gửi từng dịch vụ 1 (`POST /cruise/{id}/service-locations`) | Giữ endpoint cũ; thêm phân trang/lọc cho `requests` và thêm endpoint batch bên dưới. |
| `POST /cruise/{cruiseId}/service-locations/batch` *(Đề xuất)* | `CruiseServiceLocationController` | Req: `{expectedCruiseRevision, idempotencyKey?, items:[{serviceId, deckId, note}]}` (max 50) / Res: `{view, rowErrors[]}` | `ServiceLocationRequests.tsx` (Batch Workspace) | `CruiseServiceLocationService.proposeBatch()` | `ASM` + `TOUR_PACKAGE_MANAGE` | Lock `Cruise FOR UPDATE`, atomic transaction | Chưa có | Atomic toàn lô (nếu bất kỳ dòng lỗi validation → `422` kèm `rowErrors[]` ánh xạ theo `serviceId`, không lưu nửa vời). |
| `GET /cruises/staffing-requests/inbox` & `pipeline` *(Hiện có)* | `StaffingWorkflowController` | Res: `List<Snapshot>` | `StaffingInboxPage.tsx`, `staffing-api.ts` | `StaffingWorkflowService.inbox()`, `pipeline()` | `HR` / `SHM` / `CRM` / `OPS` | Read-only | Không phân trang (trả toàn bộ mảng); V2 định tuyến `HR_SUBMITTED` về `SHM` thay vì `CRM` | Hỗ trợ tùy chọn `page/size/status/keyword` (tương thích ngược khi không truyền); định tuyến `HR_SUBMITTED` trực tiếp sang `CRM` inbox. |
| `GET /cruises/staffing-requests/{requestId}/review-details` *(Hiện có)* | `StaffingWorkflowController` | Res: `ReviewDetails` | `StaffingV2.tsx` | `StaffingWorkflowService.reviewDetails()` | 4 vai trò đúng scope | Read-only | `StaffReview` trả `username` thay vì `fullName`; `plannedServices` thiếu walk-in; không có `concurrentDemand` | Bổ sung `fullName`, `employeeCode`, `email` (giữ `username` tương thích ngược); thêm `demandSummary` sweep-line & tái sử dụng POS. |
| `PUT /cruises/staffing-requests/{requestId}/service-placements/{serviceId}` & `area-pos/{areaId}` *(Hiện có)* | `StaffingWorkflowController` | Req: `{areaId, terminalId, expectedRevision}` / Res: `ReviewDetails` | `StaffingV2.tsx` | `StaffingWorkflowService.placeService()`, `placeAreaPos()` | `SHIP_MANAGER` (assigned) | `expectedRevision` (`409 STAFFING_REVISION_CONFLICT`) | Không tự đồng bộ `CruiseServiceLocationRequest` sang `CONFIRMED` | Tự đồng bộ đề xuất boong tương ứng khi Ship Manager xác nhận placement hợp lệ. |
| `POST /cruises/staffing-requests/{requestId}/{action}` *(Hiện có)* | `StaffingWorkflowController` | Req: `{expectedRevision, comment}` / Res: `Snapshot` | `StaffingV2.tsx` | `StaffingWorkflowService.transition()` / `transitionV2()` | Theo bảng `transition` | `expectedRevision` | V2 ép `HR_SUBMITTED → SHIP_CONFIRMED → PLANNER_CONFIRMED`; thiếu `HR_RETURN_ASM`; `clearSyncedAssignmentsOnReturn` xóa trắng | Cho phép `HR_SUBMITTED → PLANNER_CONFIRMED` (giữ `SHIP_CONFIRMED` cho bản cũ); thêm `HR_RETURN_ASM`; vô hiệu hóa có mục tiêu (`OQ-12`). |
| `GET /cruises/{cruiseId}/staff` & `staff-options` *(Hiện có)* | `CruiseStaffController` | Res: `List<CruiseStaffResponse>`, `StaffOptions` | `CruiseStaffAssignments.tsx`, `StaffingV2.tsx` | `CruiseStaffService` | `CRUISE_STAFF_READ` / `CRUISE_STAFF_ASSIGN` | Read-only | `fullName` bị gán bằng `username` (`L388`); `StaffCandidate` không có `fullName`, không phân trang | Join `Employee.full_name`, bổ sung `employeeCode`, `department`, `position` + phân trang `page/size/keyword`. |
| `GET /cruises/{cruiseId}/staff-work/candidates` & `POST .../services` *(Hiện có)* | `CruiseStaffWorkController` | Res: `List<Candidate>` | `StaffingV2.tsx`, `CruiseStaffAssignments.tsx` | `CruiseStaffWorkService` | `HR_MANAGER` (`CRUISE_STAFF_ASSIGN`) | Lock `Cruise` & `User FOR UPDATE` | `assignService()` gọi `endService()` xóa ca dịch vụ cũ; `candidates()` trả `username` và khóa `ALREADY_ASSIGNED` nếu có bất kỳ dịch vụ nào | Chuyển sang gán theo `windowId` (`PUT .../window-assignments`) dùng `requireNoOverlap()` trên `[start, end)`; join `Employee.full_name`. |
| `POST /cruises/{cruiseId}/plan-review/{action}` *(Hiện có)* | `CruiseMainflowController` | Req: `Action{expectedRevision, reason, fingerprint, ...}` / Res: `View` | `CruisePlanReview.tsx`, `CruisePlanQueuePage.tsx` | `CruiseMainflowService.transition()` | `CRM` (`SUBMIT`/`WITHDRAW`), `OPS` (`APPROVE`/`REJECT`/`REQUEST_REVISION`) | `expectedRevision` + `fingerprint` | Tách rời với `StaffingRequest.OPS_APPROVED` (duyệt 2 lần) | Đồng bộ `G07`/`G08` giữa `CruisePlanReview` và `StaffingRequest` trong 1 luồng quyết định nhất quán (`OQ-11`). |

---

## J. Kiến trúc Phủ Dịch vụ Gói (Package Coverage Architecture)

1. **Tách Preliminary Package Intent khỏi Commercial Offer Finalization:**
   - **Stage A (CRM):** CRM chọn 1 hoặc nhiều `FarePackageTemplateVersion` có `status = 'PUBLISHED'` và khớp `source_ship_id = cruise.ship_id` (tái sử dụng `CruisePackageService.publishedShipTemplates(shipId)` hiện có). Lưu vào bảng nhẹ `CruisePackageIntent(cruise_id, template_version_id, created_by, created_at)` kèm `revision`. **Không yêu cầu** `DepartureFarePackagePrice` hay `DepartureFarePackageBenefit` tại bước này.
   - **Stage B (ASM):** Hệ thống suy dẫn:
     - `RequiredServices` = tập `DISTINCT service_id` từ `FarePackageBenefit` của các `template_version_id` trong `CruisePackageIntent` (với loại `inclusion` được chốt tại `OQ-01`, tối thiểu là `INCLUDED` và `LIMITED_INCLUDED`).
     - `PlannedServices` = tập `DISTINCT service_id` hợp lệ (`Service.status = 'ACTIVE'`) trong `CruisePlannedService` của `cruise_id` (bao gồm cả dịch vụ có `requires_schedule = true` đã có khung giờ vận hành và dịch vụ walk-in `requires_schedule = false` đã được lập kế hoạch).
     - `MissingServices = RequiredServices \ PlannedServices`.
   - **Chống trùng lặp đa gói:** Nếu `Service X` (vd: Nhà hàng Buffet) xuất hiện trong cả 3 gói `Standard`, `Deluxe`, `Suite`, hệ thống chỉ tạo **1** bản ghi `CruisePlannedService(cruise_id, service_id)` và giữ mảng `sourceTemplateVersionIds[]` để hiển thị truy vết trên UI, tuyệt đối không nhân 3 nhu cầu nhân sự (`PKG-BR-04`).
2. **Bổ sung theo lô (Batch Supplementation) & Idempotency:**
   - Endpoint `POST /cruises/{cruiseId}/package-coverage/supplement` hỗ trợ 2 chế độ: `SELECTED` (truyền mảng `serviceIds[]`) hoặc `ALL_ELIGIBLE` (BE tự tính toàn tập `MissingServices` hợp lệ trên server — không giới hạn theo trang UI hiện tại).
   - Khóa `Cruise FOR NO KEY UPDATE`, kiểm tra `expectedRevision`, chèn `CruisePlannedService` với `ON CONFLICT (cruise_id, service_id) DO NOTHING`. Nếu retry do timeout mạng, kết quả hoàn toàn idempotent.
3. **Bảo toàn toàn vẹn `DepartureFarePackageBenefit` (Auto-Binding):**
   - Với quyền lợi loại `SERVICE`: `service_id` là duy nhất 1-1 (`FarePackageBenefit.service_id == DepartureFarePackageBenefit.service_id`), nên khi `DepartureFarePackage` được tạo/đồng bộ, BE có thể **tự động tạo hoặc tái sử dụng** `DepartureFarePackageBenefit` mà không bắt ASM bấm link thủ công.
   - Với quyền lợi loại `ACTIVITY` hoặc `EXCURSION`: nếu trên chuyến có đúng **1** occurrence khớp `source_activity_id`/`source_excursion_id` → tự động bind; nếu có **≥ 2** occurrence hợp lệ → đánh dấu `BINDING_SELECTION_REQUIRED` để ASM chọn đích danh occurrence áp dụng quyền lợi (tuyệt đối không tự lấy phần tử đầu tiên, bảo toàn `PKG-BR-06`).
   - Toàn bộ `price_revision`, `currency`, `usage_limit`, `inclusion`, `entitlement` và `Booking` snapshot không bị sửa đổi.
4. **Dịch vụ Walk-in (`requires_schedule = false`):**
   - `CruisePlannedService` trở thành nguồn chuẩn chung cho cả dịch vụ đặt lịch và walk-in. View `StaffingPlannedOnboardService` sẽ đọc từ `CruisePlannedService` (hợp với `ServiceSchedule` hiện hữu để tương thích ngược) nhằm đưa dịch vụ walk-in vào đúng quy trình Ship Manager placement và HR staffing mà không phải tạo slot đặt chỗ giả.

---

## K. Kiến trúc Bố trí Tàu & POS Bền vững (Ship Placement & Persistent POS Architecture)

1. **Phân tách dữ liệu bền vững trên tàu (MF1) và dữ liệu sử dụng theo chuyến (MF3):**
   - **Bền vững trên tàu (`ship_id`):**
     - `ShipModelObject` (khu vực vật lý `object_type = 'FACILITY'`, `area_usage = 'SERVICE'`, thuộc `ShipModel READY`).
     - `PosTerminal` — **đã có sẵn cột `area_object_id uuid NOT NULL`** (`V1__initial_schema.sql` L7395) biểu diễn **vị trí lắp đặt vật lý cố định của máy POS** trên tàu.
     - `PosTerminalArea(terminal_id, area_object_id, enabled)` (`L7410`) biểu diễn **quan hệ cấp quyền truy cập khu vực** (một máy POS có thể phục vụ/truy cập một hoặc nhiều khu vực hợp lệ theo chính sách).
     - `AreaServiceAssignment`, `PosAreaServicePermission`, `DeckServiceAssignment`.
   - **Sử dụng theo chuyến (`cruise_id` / `request_id`):**
     - `CruiseServiceLocationRequest` (đề xuất boong của ASM cho chuyến).
     - `StaffingActiveArea(request_id, area_id, terminal_id)` (khu vực được mở và máy POS được chọn dùng cho chuyến này).
     - `StaffingServicePlacement(request_id, service_id, area_id)` (dịch vụ nào chạy tại khu vực nào trong chuyến này).
2. **3 kịch bản tương tác POS bắt buộc:**
   - **Case A — Khu vực đã có POS hợp lệ (`StaffingAreaPos` + `'SERVICE_READ' = ANY(t.permissions)`):** Hiển thị sẵn POS đang cấu hình trên tàu với trạng thái *"Tái sử dụng POS sẵn có"*; Ship Manager chỉ cần xác nhận dùng cho chuyến mà không cấu hình lại. Chuyến khởi hành sau trên cùng tàu tự động kế thừa cấu hình này (`F00-T22`, bước 28 E2E).
   - **Case B — Khu vực chưa có POS hợp lệ:** Hiển thị nút hành động có thẩm quyền *"Cấu hình POS cho khu vực"* dẫn tới luồng POS hiện hữu kèm query `?returnTo=/admin/staffing/{requestId}&cruiseId={cruiseId}&areaId={areaId}` để bảo toàn ngữ cảnh và tự reload lại `reviewDetails` khi quay về (`F00-T23`).
   - **Case C — Cần di dời vật lý POS sang khu vực khác:** Tách hẳn thành hành động thủ công có xác nhận tường minh (`PosService.relocateTerminal()`), kiểm tra ảnh hưởng các chuyến `PUBLISHED`/`IN_PROGRESS` đang dùng terminal đó, cập nhật `PosTerminal.area_object_id` + ghi `AuditLog`, tuyệt đối không tự ý di dời ngầm khi Ship Manager chỉ đang chọn khu vực cho một chuyến (`F00-T24`).
3. **Bảo toàn `UX-06` (`OPEN-02`, `UX06-DEC-08`, `OPEN-10`):**
   - Phân loại khu vực (`SERVICE` / `ACTIVITY_SPACE` / `OTHER`) vẫn tuân thủ tuyệt đối quyết định đã khóa tại `CASMS_REQUIREMENT_DECISION_LOG.md` (chỉ sửa tay trên `DRAFT` model; dịch vụ/POS chỉ chạy trên `READY` model; cấm âm thầm hạ `SERVICE`).
   - Không áp đặt 1 POS riêng cho 1 dịch vụ; một POS hợp lệ có thể phục vụ nhiều dịch vụ trong cùng khu vực nếu `PosAreaServicePermission` cho phép. Không áp đặt yêu cầu POS onboard cho dịch vụ bờ của supplier (`cruise_stop_id IS NOT NULL`).
4. **Cổng hoàn tất `G04` & hợp nhất màn hình:**
   - Khi Ship Manager gọi `placeService()` trên `StaffingV2`, hệ thống tự động đối chiếu và chuyển `CruiseServiceLocationRequest(PENDING)` của dịch vụ đó sang `CONFIRMED` (nếu nằm trên boong hợp lệ hoặc ghi rõ ghi chú điều chỉnh khu vực), xóa bỏ tình trạng phải duyệt 2 lần ở `ServiceLocationInboxPage` và `StaffingV2`.


---

## L. Kiến trúc Khung giờ Phục vụ & Định biên Nhân sự (Serving Window & Staffing Architecture)

### L.1 Phân tách 5 khái niệm cốt lõi (`SW-BR-01..04`)

| Khái niệm | Ý nghĩa nghiệp vụ | Nguồn dữ liệu hiện tại / Đề xuất | Vai trò sở hữu |
|---|---|---|---|
| **1. Operating hours** | Khung giờ dịch vụ được phép mở cửa hàng ngày (vd `07:00–22:00`, `22:00–02:00` qua đêm) | `Service.operating_windows` / `operating_periods` (`ServiceOperatingHours.java`) | Catalog / ASM |
| **2. Operational serving windows** | Khung giờ phục vụ vận hành thực tế trên một chuyến cụ thể `[starts_at, ends_at)` kèm `required_staff_count` (áp dụng cho cả **scheduled** lẫn **walk-in**) | Mở rộng `ServiceSchedule` với `window_kind = 'OPERATIONAL' \| 'RESERVATION'` + `parent_operational_window_id` *(hoặc bảng `CruiseServiceOperationalWindow`)* (`OQ-09`) | ASM |
| **3. Customer reservation slots** | Suất đặt chỗ cho khách (vd 18:00–19:30, 19:30–21:00) cùng dùng chung 1 nhóm nhân sự của Operational Window `18:00–21:00` | `ServiceSchedule` (`window_kind = 'RESERVATION'`, `requires_schedule = true`) | ASM / Khách MF4 |
| **4. Staffing demand** | Nhu cầu nhân sự đồng thời theo thời gian thực tế, không cộng trùng đa gói, không cộng trùng slot đặt chỗ chung nhóm, không tính nhân sự supplier vào nội bộ | `StaffingDemandCalculator` tính sweep-line trên tập `OperationalWindow` + `OnboardActivity` + `ShoreExcursion (internal staff)` | System / ASM / HR |
| **5. Individual employee assignments** | Phân công nhân viên cụ thể vào từng khoảng làm việc `[starts_at, ends_at)` không chồng lấn | `StaffWindowAssignment` *(hoặc mở rộng `CruiseStaffDuty` gắn `window_id`)* | HR Manager |

### L.2 Thuật toán Tính Nhu cầu Đồng thời (Sweep-Line `[start, end)`)
- Với mọi khoảng làm việc hợp lệ $i$ có nửa khoảng $[s_i, e_i)$ và nhu cầu $r_i > 0$ (chỉ tính **nhân sự nội bộ**, bỏ qua tour/dịch vụ dùng hoàn toàn nhân sự supplier):
  1. Sinh 2 sự kiện: $(s_i, +r_i)$ và $(e_i, -r_i)$.
  2. Sắp xếp theo thời gian tăng dần; tại cùng một mốc thời gian $t$, xử lý sự kiện **kết thúc $(-r_i)$ trước sự kiện bắt đầu $(+r_i)$** để đảm bảo ngữ nghĩa nửa mở `[start, end)` (ca kết thúc `12:00` không chồng với ca bắt đầu `12:00`).
  3. Quét tuyến tính tạo danh sách các khoảng đồng nhất $[t_k, t_{k+1})$ với `concurrentDemand = sum(r_i)`.
  4. So sánh với `availableEligibleStaff` (nếu chưa xác định được availability → trả `availabilityStatus = 'UNKNOWN'`, **không hiển thị `shortage = 0`**).
- **Kiểm chứng ví dụ định lượng (`FLOW-00 §11.5`):**
  - Nhân sự khả dụng: `8`.
  - Nhà hàng `08:00–12:00` (`4`), Quầy bar `09:00–12:00` (`3`), Hồ bơi `10:00–14:00` (`3`).
  - Các khoảng quét: `[08:00, 09:00) → 4`; `[09:00, 10:00) → 7`; **`[10:00, 12:00) → 10` (thiếu `2`)**; `[12:00, 14:00) → 3`.
  - Khi ASM dời Hồ bơi sang `12:30–16:30`: `[08:00, 09:00) → 4`; **`[09:00, 12:00) → 7` (đỉnh mới = `7`)**; `[12:30, 16:30) → 3` → đủ nhân sự về mặt ước tính (HR vẫn phải kiểm tra tính khả thi phân công cá nhân + năng lực).

### L.3 Phân công Linh hoạt & Tách Điều hành Vận hành khỏi Thuyền trưởng
- **Sửa lỗi cứng 1 dịch vụ/người (`CruiseStaffWorkService.java` L185, L108):**
  - Bỏ lời gọi `endService(staffId, actorId)` tự động đóng ca dịch vụ trước khi gán dịch vụ thứ hai.
  - Gán theo `windowId` (khung giờ vận hành cụ thể); hàm `requireNoOverlap()` giữ nguyên phép kiểm tra nửa mở `target.starts_at < existing.ends_at AND existing.starts_at < target.ends_at` trên toàn bộ `CruiseStaffDutyWindow` (dịch vụ + hoạt động + tour bờ + chéo chuyến), thực thi dưới khóa `User FOR UPDATE` để chống race condition (`F00-T28..T31, T38`).
  - Bảo toàn `AreaStaffAssignment` / `StaffServiceAssignment` (bật nhiều dịch vụ hợp lệ trên khu vực tương ứng, bỏ câu `UPDATE "StaffServiceAssignment" SET enabled=false WHERE assignment_id=? AND service_id<>?` tại `StaffingWorkflowService.java` L806–808).
- **Tách Điều hành Vận hành chuyến (`HR-BR-01`, `HR-BR-02`, `OQ-05`):**
  - `CAPTAIN` chỉ giữ trách nhiệm chỉ huy hàng hải trong `CruiseStaff.role_in_cruise = 'CAPTAIN'`.
  - Không cấp global role `OPERATIONS_MANAGER` cho người điều hành 1 chuyến. Khuyến nghị dùng `SHIP_MANAGER` (hoặc một giá trị `role_in_cruise` phạm vi chuyến đã được chủ sản phẩm chốt tại `OQ-05`) làm người chịu trách nhiệm điều hành vận hành trên tàu, và đưa lên **Section 1** của workspace HR.

---

## M. Thiết kế Danh tính Nhân viên (Employee Identity Design — `UX-BR-02`)

### M.1 Chuỗi nguồn chuẩn & các điểm lỗi đã xác minh

```
"User" (user_id, username, email, status)
   │  LEFT JOIN "Employee" e ON e.user_id = u.user_id
   ▼
"Employee" (employee_id, user_id, employee_code, full_name, department, position, status)
   │
   ▼
BE DTO: { userId, fullName, employeeCode, email, username, role, position, hasEmployeeProfile }
   │
   ▼
FE Display:
  - Primary: fullName (vd: "Nguyễn Minh Anh")
  - Secondary: role / position (vd: "Nhân viên phục vụ · F&B")
  - Disambiguation (khi trùng tên hoặc tooltip): employeeCode hoặc email
  - Fallback trung thực (khi không có bản ghi Employee hoặc full_name rỗng): "Chưa cập nhật họ tên" + (email/username) — TUYỆT ĐỐI không tự tách tên từ chuỗi email.
```

### M.2 Danh sách toàn bộ Consumer BE & FE cần sửa

| Tầng | File & Vị trí xác minh | Lỗi AS-IS | Sửa TO-BE |
|---|---|---|---|
| **BE** | `CruiseStaffService.java` L388, L392, L395 | `.fullName(staff.getUser().getUsername())`; `assignedByName`/`endedByName` dùng `username` | Join `Employee.full_name` (batch lookup theo tập `user_id` tránh N+1); thêm `employeeCode`, `email`, `hasEmployeeProfile`. |
| **BE** | `CruiseStaffService.java` L79, L96 (`StaffCandidate`, `staffOptions`) | Chỉ trả `(userId, username, allowedRoles)` và sort theo `username` | Bổ sung `fullName`, `employeeCode`, `email`, `position`; sort theo `COALESCE(NULLIF(full_name,''), username)`. |
| **BE** | `StaffingWorkflowService.java` L97, L1620 (`StaffReview`, `staffRoster`) | `SELECT cs.user_id, u.username, cs.role_in_cruise` | `LEFT JOIN "Employee" e ON e.user_id = u.user_id`, trả thêm `fullName`, `employeeCode`, `email`. |
| **BE** | `CruiseStaffWorkService.java` L39, L105 (`Candidate`, `candidates`) | `SELECT u.user_id, u.username, ...` | `LEFT JOIN "Employee" e ON e.user_id = u.user_id`, trả thêm `fullName`, `employeeCode`, `email`. |
| **BE** | `CruiseWorkHandoffService.java` L46 (`SELECT_TASKS`) | `SELECT ... u.username` cho `assignee` | `LEFT JOIN "Employee" e ON e.user_id = u.user_id` trả `COALESCE(NULLIF(e.full_name,''), ...)` kèm `assigneeEmail`. |
| **FE** | `StaffingV2.tsx` L31, L97 (`ServiceStaffChoice`, chips, bảng nhân sự) | Hiển thị `{user.username}` và `staffInitials(username)` | Dùng helper dùng chung `employeeDisplayName(user)` ưu tiên `fullName`, fallback trung thực. |
| **FE** | `CruiseStaffAssignments.tsx`, `staffing-api.ts`, `cruise-staff-api.ts` | Bảng danh sách & dropdown ứng viên hiển thị `username` | Hiển thị `fullName` làm chính, `role`/`position` + `employeeCode` làm phụ, tìm kiếm theo `fullName` + `employeeCode` + `email`. |

*(Ghi chú: `CruiseMainflowService.java` L875 đã dùng `LEFT JOIN "Employee" e ON e.user_id=u.user_id` cho `submittedByName` — chuẩn mẫu cần đồng bộ sang toàn bộ các service trên.)*

---

## N. UX/UI Audit, Phân trang, Chuẩn giờ 24h & Wireframe cấu trúc

### N.1 Kiểm toán UX/UI theo màn hình (tuân thủ OceVie `DESIGN.md` & `tokens.css`)

| Màn hình FE (`CASMS_WebAdmin/src/features/...`) | Vai trò | Vấn đề AS-IS đã xác minh | Mức độ | Thiết kế TO-BE (dùng lại `AdminUI`, `DataTable`, `Modal`/`Drawer`) |
|---|---|---|---|---|
| `cruises/components/PlanPackageSelection.tsx` (185L) | `CRM` | Render toàn bộ offer bằng `<article>` xếp dọc, không phân trang/tìm kiếm; bị chặn bởi `validPlanChoice()` ở Stage A | **Cao** | Tách 2 chế độ: (1) Stage A — bảng phân trang chọn **Gói dự kiến (Template Version)** có search/filter; (2) Stage E — bảng tóm tắt **Gói thương mại & Giá** kèm Drawer xem quyền lợi. |
| `cruises/components/CruisePrograms.tsx` (508L) | `ASM` | Chưa có workspace đối chiếu `MissingServices`; bảng hoạt động/tour/khung giờ không phân trang | **Cao** | Thêm tab/panel **Phủ dịch vụ gói (Package Coverage)** với KPI (`Cần có / Đã lập / Còn thiếu / Lỗi`), search, filter, phân trang, multi-select, nút chính `"Bổ sung dịch vụ còn thiếu"`. |
| `cruises/components/ServiceLocationRequests.tsx` (105L) | `ASM`, `SHM` | L79–86 lặp 1 `<form>` đầy đủ (chọn boong + textarea + nút `"Gửi đề nghị"`) cho từng dịch vụ; bảng đề nghị đã gửi chưa phân trang | **Cao** | **Batch Editing Workspace**: giữ catalog picker phân trang + multi-select xuyên trang; khu vực nháp đổi thành compact `DataTable` có inline chọn boong + bulk gán boong + Drawer ghi chú chi tiết + footer gửi lô 1 lần (`POST .../batch`) + báo lỗi từng dòng. |
| `cruises/staffing/StaffingV2.tsx` (1365L) | `SHM`, `HR`, `CRM`, `OPS` | L37–95 vẫn có bước `HR_SUBMITTED → SHIP_CONFIRMED` thừa; `ServiceStaffChoice` dùng `<select>` không tìm kiếm/phân trang, hiện `username`; không có timeline khung giờ & cảnh báo chồng lấn đồng thời | **Rất cao** | (1) Cập nhật stepper 6 bước chuẩn; (2) Ship Manager: bảng khu vực & POS phân trang nhấn mạnh mục thiếu POS + badge tái sử dụng POS; (3) HR: bố cục Leadership-first → Dịch vụ theo khung giờ → Hoạt động → Tour bờ + bảng ứng viên phân trang tìm theo tên thật; (4) Timeline ngày + bảng phân trang bổ trợ. |
| `cruises/staffing/StaffingInboxPage.tsx` (1198L) & `CruiseWorkHandoff.tsx` (699L) | `ASM`, `SHM`, `HR`, `CRM`, `OPS` | Không phân trang, tải toàn bộ mảng yêu cầu | **Trung bình** | Server-side pagination (`page=0, size=10/20`), filter theo trạng thái & tìm kiếm mã/tên chuyến. |
| `cruises/components/CruisePlanReview.tsx` (551L) & `CruisePlanWorkspace.tsx` (222L) | `CRM`, `OPS` | Chưa có tổng quan hợp nhất bằng chứng ASM + Ship + HR ngay tại màn hình trình duyệt; phải đi qua nhiều tab con | **Cao** | **Final Planning Review Workspace**: Summary cards (ASM / Ship & POS / HR Coverage / Gói & Giá) + bảng chi tiết phân trang theo yêu cầu + blocker hành động rõ ràng. |
| `service-packages/components/ServiceHoursEditor.tsx` (129L) & `ServiceSchedules.tsx` (89L) | `ASM` | Dùng native `<input type="time">` (L78, L86) và `<input type="datetime-local">` (L83) gây hiển thị `AM/PM`/`SA/CH` | **Cao** | Thay bằng component OceVie 24h `Time24Input` / `DateTime24Input` (`HH:mm`), gắn nhãn `(+1 ngày)` rõ ràng cho ca qua đêm. |

### N.2 Kiểm toán Phân trang toàn bộ 21 danh sách đa bản ghi (`UX-BR-01`)

| # | Danh sách / Hàng đợi | Vị trí FE hiện tại | Trạng thái AS-IS | Yêu cầu TO-BE |
|---|---|---|---|---|
| 1 | Danh sách chuyến khởi hành | `cruises/pages/CruiseListPage.tsx` | Có phân trang | Giữ & chuẩn hóa |
| 2 | Hàng đợi duyệt hồ sơ (`CruisePlanQueuePage`) | `cruises/pages/CruisePlanQueuePage.tsx` | Có phân trang | Giữ & đồng bộ trạng thái |
| 3 | Hộp thư ASM (`CruiseWorkHandoff`) | `cruises/components/CruiseWorkHandoff.tsx` | **Chưa phân trang** | Thêm server-side pagination |
| 4 | Hộp thư Ship Manager (`StaffingInboxPage` + `ServiceLocationInboxPage`) | `StaffingInboxPage.tsx`, `ServiceLocationInboxPage.tsx` | **Chưa phân trang** | Thêm server-side pagination + hợp nhất luồng vào `StaffingInboxPage` |
| 5 | Hộp thư HR (`StaffingInboxPage`) | `StaffingInboxPage.tsx` | **Chưa phân trang** | Thêm server-side pagination |
| 6 | Hàng đợi rà soát CRM (`CruisePlanWorkspace` / `StaffingInboxPage`) | `StaffingInboxPage.tsx` | **Chưa phân trang** | Thêm server-side pagination |
| 7 | Hàng đợi duyệt OPS (`OperationsPlanningTasks` / `CruisePlanQueuePage`) | `OperationsPlanningTasks.tsx` | Có phân trang | Giữ & đồng bộ |
| 8 | Danh mục gói (`DeparturePackageManager` / `PlanPackageSelection`) | `PlanPackageSelection.tsx` | **Chưa phân trang** | Server-side/local pagination + search/filter |
| 9 | Danh sách quyền lợi / thành phần gói | `PackageBenefitsEditor.tsx`, `PlanPackageSelection.tsx` | **Chưa phân trang** | Local pagination trong Drawer/Table khi > 10 mục |
| 10 | Danh mục dịch vụ (`service-locations/options`) | `ServiceLocationRequests.tsx` | **Đã có server-side pagination** (`size=10`) | Giữ & bảo toàn selection xuyên trang |
| 11 | Danh sách phủ dịch vụ gói (`PackageCoverage`) | *(Mới — `FLOW-01`)* | Chưa có | Server-side pagination + "Chọn trang này" vs "Bổ sung tất cả đủ điều kiện" |
| 12 | Bảng nháp đề xuất bố trí dịch vụ | `ServiceLocationRequests.tsx` | **Form lặp, không phân trang** | Compact `DataTable` có local pagination, giữ nguyên draft khi đổi trang |
| 13 | Bảng đề xuất đã gửi / bị trả lại | `ServiceLocationRequests.tsx` L88 | **Chưa phân trang** | Thêm server-side/local pagination + tab lọc `PENDING / RETURNED / CONFIRMED` |
| 14 | Danh sách hoạt động trên tàu | `CruisePrograms.tsx` | **Chưa phân trang** | Timeline theo ngày + bảng phân trang bổ trợ |
| 15 | Danh sách tour bờ | `CruisePrograms.tsx` | **Chưa phân trang** | Nhóm theo cảng ghé + bảng phân trang |
| 16 | Danh sách khu vực vật lý (Ship Manager) | `StaffingV2.tsx` | **Chưa phân trang** | Bảng phân trang + lọc khu vực chưa có POS/chưa mở |
| 17 | Danh sách máy POS | `StaffingV2.tsx` / POS pages | **Chưa phân trang** trong `StaffingV2` | Bảng phân trang + lọc trạng thái enabled/area |
| 18 | Danh sách ứng viên nhân viên (`staffOptions`, `candidates`) | `CruiseStaffAssignments.tsx`, `StaffingV2.tsx` | **Chưa phân trang** (dropdown dài) | Server-side pagination + search theo `fullName` + lọc năng lực & khả dụng |
| 19 | Danh sách nhân sự đã phân công | `CruiseStaffAssignments.tsx`, `StaffingV2.tsx` | **Chưa phân trang** | Bảng phân trang + lọc theo vị trí/dịch vụ/ca |
| 20 | Bảng chi tiết trong CRM Final Review & OPS Review | `CruisePlanReview.tsx` | **Chưa phân trang** | Summary-first + bảng chi tiết phân trang |
| 21 | Danh sách mục bị trả lại / cần bổ sung | `CruiseWorkHandoff.tsx`, `StaffingInboxPage.tsx` | **Chưa phân trang** | Filter `RETURNED` + phân trang |

### N.3 Kiểm toán Chuẩn giờ 24h `HH:mm` (`UX-BR-03` — 44 tệp WebAdmin đã quét)
- **Nguyên nhân gốc đã xác minh:**
  1. `CASMS_WebAdmin/src/shared/lib/journey-time.ts` L41 (`journeyTime()`) gọi `new Intl.DateTimeFormat('vi-VN', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' })` **thiếu `hourCycle: 'h23'`** (trái ngược với `zonedInput()` ở L13 có `hourCycle: 'h23'`).
  2. **16 input `<input type="time">`** (tại `ServiceHoursEditor.tsx` L78/86, `CruiseActivityFields.tsx` L66/74, `PortCallWindows.tsx` L64/65, `DayPane.tsx` L218/278/296/320, `PlanDrawers.tsx` L184/215/228/476/488, `TripInfoPage.tsx` L102) và **27 input `<input type="datetime-local">`** (tại `ServiceSchedules.tsx` L83, `CruiseDateTimeFields.tsx` L14, `CruiseActivityEditor.tsx` L46/47, `ScopedProgramEditor.tsx` L72/73, `ActivityTimeRepair.tsx` L36/37, `CruisePlanReview.tsx` L523, `DepartureData.tsx` L376/377, `DisembarkationPlan.tsx` L191, `DepartureCruisePackages.tsx`, `Addons.tsx`, `Workspace.tsx`, `ActivityOperations.tsx`, `ActivityFormPage.tsx`, `RegulationFormPage.tsx`, `RegulationListPage.tsx`, `OperationDialog.tsx`) phụ thuộc hoàn toàn vào locale hệ điều hành/trình duyệt nên hiển thị `AM/PM` hoặc `SA/CH`.
  3. **20+ vị trí `Intl.DateTimeFormat`** khác (`ActivitySchedule.tsx`, `CruiseUI.tsx`, `StaffingInboxPage.tsx`, `cruise-validation.ts`, `itinerary.ts`, `port-location.ts`, `port-rules.ts`, `catalog-editor.ts`, `operational-issues/*`, `ship-deck-cabin/*`, `CancellationCases.tsx`) cần chuẩn hóa qua 1 formatter dùng chung `hourCycle: 'h23'`.
- **Giải pháp OceVie (`FLOW-04`):** Tạo 1 formatter dùng chung `format24h(instant, zone)` (`hourCycle: 'h23'`, `2-digit` giờ/phút) và 2 control tái sử dụng `Time24Field` (`HH:mm` có mask/select 00..23 & 00..59, hỗ trợ bàn phím) và `DateTime24Field` (ngày `YYYY-MM-DD` + `Time24Field`), bảo toàn tuyệt đối `Instant` ISO-8601, `PortTimeZoneHelper` và hiển thị rõ `(+1 ngày)` cho khoảng qua đêm `22:00–02:00`. Rà soát tương thích hiển thị `CASMS_WebBooking` không làm đổi hợp đồng API.

### N.4 Wireframe cấu trúc (Low-Fidelity) cho 4 Workspace trọng yếu

```text
[1] ASM — PACKAGE SERVICE COVERAGE WORKSPACE (FLOW-01)
┌────────────────────────────────────────────────────────────────────────────┐
│ Chuyến: CR-2026-01 · Tàu: OceVie Star · Gói dự kiến: Standard, Deluxe      │
│ [Cần có: 12]  [Đã lập: 8]  [Còn thiếu: 4]  [Lỗi/Ngừng HĐ: 0]               │
├────────────────────────────────────────────────────────────────────────────┤
│ Tìm dịch vụ: [___________]  Trạng thái: [Còn thiếu v]  Gói: [Tất cả v]     │
│ [x] Chọn trang này (4)   [Bổ sung đã chọn (4)]   [Bổ sung tất cả thiếu (4)]│
├─────┬──────────────────────┬────────────────┬──────────────┬───────────────┤
│ Sel │ Dịch vụ              │ Gói nguồn      │ Loại / Lịch  │ Trạng thái    │
├─────┼──────────────────────┼────────────────┼──────────────┼───────────────┤
│ [x] │ Nhà hàng Buffet      │ Standard,Delux │ Walk-in      │ Còn thiếu     │
│ [x] │ Spa Trị liệu         │ Deluxe         │ Đặt lịch     │ Còn thiếu     │
└─────┴──────────────────────┴────────────────┴──────────────┴───────────────┘
│ < Trang 1 / 2 > · Tổng 12 dịch vụ                  [Chuyển bước Đề xuất boong]
```

```text
[2] ASM — SERVICE LOCATION BATCH WORKSPACE (FLOW-02)
┌────────────────────────────────────────────────────────────────────────────┐
│ Đề xuất boong dịch vụ · Nháp: 5 | Đủ thông tin: 4 | Thiếu boong: 1         │
│ Tab: [Chọn & Nháp (5)] [Đã gửi (8)] [Bị trả lại (1)]                       │
├────────────────────────────────────────────────────────────────────────────┤
│ Bulk: Đã chọn 3 dòng → Gán boong: [Boong 5 - Nhà hàng v] [Áp dụng]         │
├─────┬──────────────────────┬────────────────────┬─────────────┬────────────┤
│ Sel │ Dịch vụ              │ Boong đề xuất *    │ Ghi chú     │ Chi tiết   │
├─────┼──────────────────────┼────────────────────┼─────────────┼────────────┤
│ [x] │ Nhà hàng Buffet      │ [Boong 5 v]        │ Gần sảnh... │ [Drawer >] │
│ [x] │ Quầy Bar Hồ bơi      │ [Chọn boong... v]  │ (Thiếu!)    │ [Drawer >] │
└─────┴──────────────────────┴────────────────────┴─────────────┴────────────┘
│ Footer cố định: 4/5 hợp lệ · [Lưu tạm]  [Gửi đề xuất theo lô (5 dịch vụ)]  │
```

```text
[3] ASM & HR — SERVING WINDOW TIMELINE + CONCURRENT DEMAND (FLOW-04 & FLOW-06)
┌────────────────────────────────────────────────────────────────────────────┐
│ Ngày 2 (2026-08-12 · Asia/Ho_Chi_Minh · 24h)   [< Ngày trước] [Ngày sau >] │
│ Đỉnh đồng thời: 10 NV (10:00–12:00) | Khả dụng: 8 NV | Thiếu: 2 NV [Cảnh báo]│
├────────────────┬──────┬──────┬──────┬──────┬──────┬──────┬──────┬──────────┤
│ Dịch vụ / Ca   │08:00 │09:00 │10:00 │11:00 │12:00 │13:00 │14:00 │ Định biên│
├────────────────┼──────┼──────┼──────┼──────┼──────┼──────┼──────┼──────────┤
│ Nhà hàng       │████████████████████│      │      │      │      │ 4/4 NV   │
│ Quầy Bar       │      │█████████████│      │      │      │      │ 3/3 NV   │
│ Hồ bơi         │      │      │███████████████████████████│      │ 1/3 NV ! │
│ Tổng đồng thời │  4   │  7   │ 10!  │ 10!  │  3   │  3   │  0   │          │
└────────────────┴──────┴──────┴──────┴──────┴──────┴──────┴──────┴──────────┘
│ [Chuyển chế độ Bảng phân trang]   [+ Thêm khung giờ]   [Nhân bản khung]    │
```

```text
[4] HR — LEADERSHIP-FIRST STAFFING WORKSPACE (FLOW-06)
┌────────────────────────────────────────────────────────────────────────────┐
│ 1. ĐIỀU HÀNH VẬN HÀNH CHUYẾN (Ưu tiên · Tách biệt Thuyền trưởng)           │
│    • Điều hành vận hành: Nguyễn Văn A (EMP-004) [Đổi]                      │
│    • Thuyền trưởng (CAPTAIN): Trần Minh B (EMP-001) [Đổi]                  │
├────────────────────────────────────────────────────────────────────────────┤
│ 2. PHÂN CÔNG DỊCH VỤ THEO KHUNG GIỜ  |  3. HOẠT ĐỘNG  |  4. TOUR BỜ        │
│ Tìm nhân viên theo tên thật: [Nguyễn...]  Lọc: [Khả dụng v]                │
│ • Nhà hàng (08:00–12:00) [4/4] · Hồ bơi (12:30–16:30) [3/3]                │
│   → Lê Thị C (EMP-012) phục vụ cả 2 ca không trùng giờ [Hợp lệ]            │
├────────────────────────────────────────────────────────────────────────────┤
│ Cổng G05: Đạt · Cổng G06: Đạt (0 xung đột)  → [Hoàn tất & Gửi trực tiếp CRM]
```

---

## O. Database Impact Matrix (Kiến trúc CSDL & Chiến lược Migration — Không tạo Migration trong FLOW-00)

*(Tất cả thay đổi bên dưới là **đề xuất forward-only** cho `V19+` trên `src/main/resources/db/migration/` và đồng bộ checksum `migration-checksums.properties` khi triển khai `FLOW-01..08`; **tuyệt đối không sửa `V1..V18`**.)*

| Pha | Đối tượng DB đề xuất | Cấu trúc hiện tại | Thay đổi đề xuất & Mục đích | PK / FK / Uniqueness / Index | Khóa & Giao dịch | Tương thích lịch sử & Backfill |
|---|---|---|---|---|---|---|
| `FLOW-01` | `CruisePackageIntent` *(bảng mới)* | Chưa có | Lưu ý định chọn gói sơ bộ của CRM theo `FarePackageTemplateVersion` đã `PUBLISHED` | PK `(cruise_id, template_version_id)`; FK `cruise_id -> Cruise`, `template_version_id -> FarePackageTemplateVersion`; `intent_revision` trên `Cruise` hoặc bảng header | Lock `Cruise FOR NO KEY UPDATE` | Không ảnh hưởng chuyến cũ; chuyến cũ giữ `CruisePlanPackageSelection`. |
| `FLOW-01` | `CruisePlannedService` *(bảng mới)* | Chỉ có `ServiceSchedule` (bỏ sót walk-in) | Nguồn chuẩn danh sách dịch vụ onboard/walk-in đã lên kế hoạch cho chuyến, chống trùng đa gói | PK `planned_service_id`; `UNIQUE(cruise_id, service_id)`; FK `cruise_id`, `service_id`; cột `source_kind` (`PACKAGE \| MANUAL`), `default_required_staff` | `ON CONFLICT (cruise_id, service_id) DO NOTHING` | Backfill tự động từ `SELECT DISTINCT cruise_id, service_id FROM "ServiceSchedule"` cho chuyến `DRAFT`/`PUBLISHED`. |
| `FLOW-01` / `FLOW-03` | `StaffingPlannedOnboardService` *(view cập nhật)* | `V1` L8692 chỉ đọc `ServiceSchedule` | `CREATE OR REPLACE VIEW` lấy `UNION` từ `CruisePlannedService` và `ServiceSchedule` (`cruise_stop_id IS NULL`) | Giữ nguyên tên cột `(cruise_id, service_id, service_name)` | Read-only view | 100% tương thích ngược với mọi query hiện hữu. |
| `FLOW-04` | `ServiceSchedule` *(mở rộng tối thiểu)* | `V1` L3971 (`location NOT NULL`, chỉ cho `requires_schedule=true`) | Cho phép `location` nullable khi `cruise_stop_id IS NULL` (trước Stage C), thêm `window_kind VARCHAR(16) DEFAULT 'RESERVATION'` (`OPERATIONAL \| RESERVATION`) và `parent_window_id UUID NULL` | FK `parent_window_id -> ServiceSchedule(service_schedule_id)`; Index `(cruise_id, service_id, starts_at, ends_at)` | Lock `Cruise` & `ServiceSchedule FOR UPDATE` | Dữ liệu cũ tự động mang `window_kind = 'RESERVATION'`, không mất bản ghi hay `ServiceRequest`. |
| `FLOW-06` | `CruiseStaffDuty` *(mở rộng tối thiểu)* | `V1` L3459 chỉ lưu `(cruise_staff_id, service_id)` không có `service_schedule_id` | Bổ sung cột nullable `service_schedule_id UUID` (tham chiếu operational window) để 1 nhân viên có thể nhận nhiều khung giờ không trùng của nhiều dịch vụ | FK `service_schedule_id -> ServiceSchedule`; Partial unique index `(cruise_staff_id, service_schedule_id) WHERE ended_at IS NULL` | Lock `User FOR UPDATE` + check overlap trên `CruiseStaffDutyWindow` | Dữ liệu cũ (`service_schedule_id IS NULL`) giữ nguyên ngữ nghĩa service-level duty lịch sử; view `CruiseStaffDutyWindow` hỗ trợ cả 2 nhánh. |
| `FLOW-07` | `StaffingRequest` *(kiểm tra constraint)* | `V1` L8775: `V2` **đã không đòi** `ship_confirmed_by` | **Không cần sửa constraint** nếu dùng `workflow_version='V2'` cho luồng mới (chỉ cập nhật Java/FE). Nếu chọn tách `'V3'` (`OQ-10`), chỉ cần mở rộng `CHECK (workflow_version IN ('LEGACY','V2','V3'))` | Giữ nguyên PK/FK & toàn bộ bản ghi `SHIP_CONFIRMED` lịch sử | Lock `StaffingRequest FOR UPDATE` | Không bulk-update trạng thái lịch sử (`F00-T05`). |

---

## P. File/Class/Method Impact Matrix (Ma trận Tác động Mã nguồn đã Xác minh)

| Repo | Đường dẫn chính xác (đã xác minh tồn tại) | Class / Component | Method / Khu vực | Nguyên nhân gốc | AS-IS | TO-BE | Phụ thuộc | Rủi ro | Pha | Tác động Test |
|---|---|---|---|---|---|---|---|---|---|---|
| **BE** | `src/main/java/com/casms/ship/service/CruisePlanPackageSelectionService.java` | `CruisePlanPackageSelectionService` | `save()`, `read()`, `blockers()` | `CD-01` | Gọi `validPlanChoice()` ngay ở Stage A | Tách `saveIntents()`/`readIntents()` ở Stage A; giữ `save()` chốt thương mại ở Stage E | `CruisePackageService` | Trung bình | `FLOW-01` | Mới + sửa test selection |
| **BE** | `src/main/java/com/casms/cruisepackage/service/CruisePackageService.java` | `CruisePackageService` | `publishedShipTemplates()`, `bindBenefit()`, `validPlanChoice()` | `CD-01`, `PKG-BR-06` | Đòi bind thủ công mọi benefit | Bổ sung auto-bind an toàn khi duy nhất; giữ nguyên giá/entitlement | `CruisePlannedService` | Cao | `FLOW-01` | Regression package/entitlement |
| **BE** | `src/main/java/com/casms/ship/service/CruiseWorkHandoffService.java` | `CruiseWorkHandoffService` | `asmIssues()`, `respond()`, `SELECT_TASKS` | `CD-02`, `CD-05`, `UX-BR-02` | Bỏ sót walk-in, ép `location`, đọc `u.username` | Kiểm tra `G02`+`G03` đầy đủ, bỏ ép `location` onboard, join `Employee.full_name` | `PackageCoverageService` | Cao | `FLOW-01`, `FLOW-04` | `CruiseWorkHandoffServiceTest` |
| **BE** | `src/main/java/com/casms/ship/controller/CruiseServiceLocationController.java` & `service/CruiseServiceLocationService.java` | `CruiseServiceLocationService` | `propose()`, `view()`, `review()` | `UX-BR-04`, `CD-06` | Chỉ nhận 1 dịch vụ/request; `requests` chưa phân trang | Thêm `proposeBatch()` atomic + phân trang `requests` | `DeckServiceAssignmentService` | Thấp | `FLOW-02` | `CruiseServiceLocationServiceTest` |
| **BE** | `src/main/java/com/casms/servicepackage/service/ServiceScheduleManagementService.java` | `ServiceScheduleManagementService` | `configure()`, `create()`, `update()` | `CD-02`, `CD-05` | Chặn `location` rỗng & `!requiresSchedule` | Hỗ trợ `window_kind = OPERATIONAL` cho walk-in & deferred onboard location | `StaffingWorkflowService` | Cao | `FLOW-04` | `ServiceScheduleEditingTest`, `ServiceOperatingHoursTest` |
| **BE** | `src/main/java/com/casms/staffing/StaffingWorkflowService.java` | `StaffingWorkflowService` | `transitionV2()`, `inbox()`, `pipeline()`, `ready()`, `readServiceNeeds()`, `placeV2()`, `staffRoster()`, `clearSyncedAssignmentsOnReturn()` | `FLOW-BR-04`, `CD-04`, `CD-06`, `SW-BR-03`, `UX-BR-02`, `DATA-BR-02` | Bắt buộc `SHIP_CONFIRMED`; tính `MAX`; xóa trắng khi return; dùng `u.username` | Bỏ SM lần 2 trên luồng chuẩn; tính sweep-line; đồng bộ SL; join `Employee.full_name`; vô hiệu hóa có mục tiêu | `CruiseStaffWorkService`, `CruiseMainflowService` | Rất cao | `FLOW-03`, `FLOW-06`, `FLOW-07` | `StaffingWorkflowServiceTest` |
| **BE** | `src/main/java/com/casms/ship/service/CruiseStaffWorkService.java` | `CruiseStaffWorkService` | `assignService()`, `candidates()`, `requireNoOverlap()`, `workPlan()` | `HR-BR-03`, `UX-BR-02` | `endService()` hủy ca cũ; trả `u.username` | Gán theo `windowId` không hủy ca không trùng; join `Employee.full_name` | `StaffingWorkflowService` | Cao | `FLOW-06` | `CruiseStaffWorkServiceTest` |
| **BE** | `src/main/java/com/casms/ship/service/CruiseStaffService.java` | `CruiseStaffService` | `toResponse()`, `staffOptions()` | `UX-BR-02`, `UX-BR-01` | `.fullName(getUsername())`; không phân trang | Join `Employee.full_name` + fallback trung thực + phân trang | `EmployeeAccountService` | Thấp | `FLOW-06` | `CruiseStaffServiceTest` |
| **BE** | `src/main/java/com/casms/ship/service/CruiseMainflowService.java` | `CruiseMainflowService` | `transition()`, `planBlockers()`, `get()`, `setReady()` | `CD-04` (`OQ-11`) | Tách rời với `StaffingRequest.OPS_APPROVED` | Đồng bộ duyệt cuối `G07`/`G08` với `StaffingRequest`, giữ tách `SET_READY` | `StaffingWorkflowService` | Cao | `FLOW-07`, `FLOW-08` | `Flow02OperationsScopeTest`, PG integration |
| **FE** | `CASMS_WebAdmin/src/features/cruises/components/PlanPackageSelection.tsx` | `PlanPackageSelection` | Stage A Intent + Stage E Final | `CD-01`, `UX-BR-01` | Stacked cards, kẹt `validPlanChoice` | Tách Intent picker phân trang & Final review | `plan-packages.ts` | Trung bình | `FLOW-01`, `FLOW-05` | Vitest + Playwright |
| **FE** | `CASMS_WebAdmin/src/features/cruises/components/CruisePrograms.tsx` | `CruisePrograms` | Coverage + Activities + Excursions | `PKG-BR-02`, `UX-BR-01` | Thiếu Coverage workspace & phân trang | Thêm `PackageCoverageWorkspace`, timeline + bảng phân trang | `scoped-package.ts` | Trung bình | `FLOW-01`, `FLOW-05` | Vitest + Playwright |
| **FE** | `CASMS_WebAdmin/src/features/cruises/components/ServiceLocationRequests.tsx` | `ServiceLocationRequests` | Draft list & submit | `UX-BR-04`, `SL-BR-01` | Lặp `<form>` theo từng dịch vụ | Batch `DataTable` + inline/bulk deck + Drawer + batch submit | `service-location-selection.ts` | Thấp | `FLOW-02` | Vitest + Playwright |
| **FE** | `CASMS_WebAdmin/src/shared/lib/journey-time.ts` + 44 tệp WebAdmin | `journeyTime()`, `ServiceHoursEditor`, `ServiceSchedules`, `CruiseDateTimeFields`, `PlanDrawers`, ... | Format & input giờ | `UX-BR-03` | Thiếu `hourCycle:'h23'`, dùng native `type="time"`/`datetime-local` | Chuẩn hóa `hourCycle:'h23'` & OceVie `Time24Field`/`DateTime24Field` | `AdminUI.tsx` | Trung bình | `FLOW-04` | Unit test locale + overnight |
| **FE** | `CASMS_WebAdmin/src/features/cruises/staffing/StaffingV2.tsx` & `StaffingInboxPage.tsx` | `StaffingV2`, `StaffingInboxPage` | Stepper, POS, HR, CRM, Pagination | `FLOW-BR-04`, `UX-BR-01`, `UX-BR-02` | Ép bước SM lần 2; hiện `username`; không phân trang | 6 bước chuẩn; POS reuse; HR leadership-first; tên thật; phân trang | `staffing-api.ts` | Cao | `FLOW-03`, `FLOW-06`, `FLOW-07` | Vitest + Playwright |
| **FE** | `CASMS_WebAdmin/src/features/cruises/components/CruisePlanReview.tsx` & `CruisePlanWorkspace.tsx` | `CruisePlanReview`, `CruisePlanWorkspace` | CRM Final Review & OPS Approval | `CD-04`, `CRM-BR-01` | Thiếu tổng quan tích hợp ASM/Ship/HR | Summary-first integrated dossier + 1 quyết định duyệt mạch lạc | `mainflow-api.ts` | Trung bình | `FLOW-07`, `FLOW-08` | Playwright E2E |

---

## Q. Ma trận Kiểm thử Nghiệm thu & Hồi quy (`F00-T01..T65`) + Kịch bản E2E Chuẩn

> **Nguyên tắc trung thực bằng chứng:** Trong pha `FLOW-00`, **CHỈ `F00-T01` và `F00-T02` được xác minh qua kiểm tra tĩnh mã nguồn/Git** (`STATIC AUDIT VERIFIED`). Toàn bộ `F00-T03..T65` là **KẾ HOẠCH KIỂM THỬ (PLANNED)** cho `FLOW-01..09`, không ghi nhận `PASS` giả.

### Q.1 Ánh xạ 11 bộ test BE hiện hữu (đã xác minh đường dẫn thực tế)
- `ship/service/CruiseWorkHandoffServiceTest.java` · `staffing/StaffingWorkflowServiceTest.java` · `ship/service/CruiseServiceLocationServiceTest.java` · `ship/service/CruiseStaffWorkServiceTest.java` · `ship/service/CruiseStaffServiceTest.java` · `identity/service/EmployeeAccountServiceTest.java` · `servicepackage/service/ServiceOperatingHoursTest.java` · `servicepackage/service/ServiceScheduleEditingTest.java` · `ship/service/ScheduleMaterializationServiceTest.java` · `trip/service/TripScheduleVersionServiceTest.java` · `ship/service/ItineraryProgramPolicyTest.java`.

### Q.2 Ma trận `F00-T01..T65`

| Nhóm | Test ID | Mô tả kịch bản | Trạng thái FLOW-00 | Bộ test hiện có / Cần sửa / Cần mới | Pha chạy | Phụ thuộc QĐ |
|---|---|---|---|---|---|---|
| **A. Baseline & Workflow** | `F00-T01` | Xác minh baseline FE (`0a3007e`) & BE (`1b1e40b` vs `086e2a7`) | **STATIC VERIFIED** | `git rev-parse`, `git status` | `FLOW-00` | — |
| | `F00-T02` | Tái hiện luồng V2 hiện tại có bước SM lần 2 `SHIP_CONFIRMED` | **STATIC VERIFIED** | `StaffingWorkflowServiceTest.java` | `FLOW-00` | — |
| | `F00-T03` | Luồng chuẩn 6 chặng `CRM → ASM → SHM → HR → CRM → OPS` | PLANNED | Sửa `StaffingWorkflowServiceTest` + mới PG E2E | `FLOW-07`, `FLOW-09` | `OQ-10` |
| | `F00-T04` | Không có bước xác nhận bắt buộc lần 2 của Ship Manager sau HR | PLANNED | Sửa `StaffingWorkflowServiceTest` | `FLOW-07` | `OQ-10` |
| | `F00-T05` | Tương thích đọc/tiếp tục bản ghi lịch sử `SHIP_CONFIRMED` | PLANNED | Mới trong `StaffingWorkflowServiceTest` + PG IT | `FLOW-07`, `FLOW-09` | `OQ-10` |
| | `F00-T06` | Bootstrap khi thiếu `SHIP_MANAGER` không gây deadlock | PLANNED | Mở rộng `CruiseWorkHandoffServiceTest` & `StaffingWorkflowServiceTest` | `FLOW-03`, `FLOW-06` | `OQ-06` |
| **B. Package & ASM** | `F00-T07` | CRM chốt Preliminary Package Intent trước khi ASM cấu hình | PLANNED | Mới `CruisePackageIntentTest` | `FLOW-01` | `OQ-03` |
| | `F00-T08` | Tính đúng tập `RequiredServices` từ gói dự kiến | PLANNED | Mới `PackageCoverageServiceTest` | `FLOW-01` | `OQ-01` |
| | `F00-T09` | Dịch vụ trùng ở nhiều gói không tạo trùng kế hoạch/định biên | PLANNED | Mới `PackageCoverageServiceTest` | `FLOW-01` | — |
| | `F00-T10..T12` | Bổ sung đã chọn, bổ sung tất cả đủ điều kiện, retry idempotent | PLANNED | Mới `PackageCoverageServiceTest` + PG IT | `FLOW-01` | — |
| | `F00-T13` | Bảo toàn `DepartureFarePackageBenefit` (auto-bind + hỏi khi đa occurrence) | PLANNED | Mở rộng `CruisePackageService` tests | `FLOW-01` | `OQ-04` |
| | `F00-T14` | Thiếu dịch vụ gói chặn hoàn tất ASM (`G02`) | PLANNED | Mở rộng `CruiseWorkHandoffServiceTest` | `FLOW-01` | `OQ-01` |
| | `F00-T15` | Dịch vụ walk-in (`requires_schedule=false`) được phủ và định biên | PLANNED | Mới trong `PackageCoverageServiceTest` + `StaffingWorkflowServiceTest` | `FLOW-01`, `FLOW-04` | `OQ-02` |
| | `F00-T16` | ASM hoàn tất không cần khu vực vật lý/POS/nhân sự hạ nguồn | PLANNED | Mở rộng `CruiseWorkHandoffServiceTest` | `FLOW-01`, `FLOW-02` | — |
| | `F00-T17` | Từ chối chương trình/nguồn không hợp lệ | PLANNED | Giữ `ItineraryProgramPolicyTest` | `FLOW-01`, `FLOW-05` | — |
| **C. SL & POS** | `F00-T18..T21` | Chọn xuyên trang, batch submit SL, lỗi từng dòng, ASM chỉ đề xuất boong | PLANNED | Mở rộng `CruiseServiceLocationServiceTest` + FE Vitest/Playwright | `FLOW-02` | — |
| | `F00-T22..T24` | Tái sử dụng POS sẵn có, khôi phục khi thiếu POS, di dời POS thủ công có audit | PLANNED | Mở rộng `StaffingWorkflowServiceTest` + `PosService` IT | `FLOW-03` | `OQ-07`, `OQ-08` |
| | `F00-T25..T26` | Chặn khu vực/POS khác tàu; thiếu placement chặn `G04` | PLANNED | Giữ & mở rộng `StaffingWorkflowServiceTest` | `FLOW-03` | `OQ-07` |
| **D. SW & Staffing** | `F00-T27` | Tính đúng nhu cầu đồng thời sweep-line (fixture 8 NV → đỉnh 10 thiếu 2 → dời ca đỉnh 7) | PLANNED | Mới `StaffingDemandCalculatorTest` | `FLOW-04` | `OQ-09` |
| | `F00-T28..T31` | Tái sử dụng nhân viên không trùng giờ; chặn trùng dịch vụ/hoạt động/tour bờ | PLANNED | Sửa & mở rộng `CruiseStaffWorkServiceTest` | `FLOW-06` | `OQ-09` |
| | `F00-T32..T34` | Không tính supplier vào nội bộ; không nhân đôi reservation slot chung nhóm; Unknown ≠ 0 thiếu | PLANNED | Mới `StaffingDemandCalculatorTest` | `FLOW-04`, `FLOW-06` | — |
| | `F00-T35..T36` | Tách điều hành chuyến với `CAPTAIN`; phủ đủ từng khung trước `HR_SUBMITTED` | PLANNED | Mở rộng `StaffingWorkflowServiceTest` & `CruiseStaffServiceTest` | `FLOW-06` | `OQ-05`, `OQ-14` |
| | `F00-T37..T38` | Đổi giờ re-validate phân công bị ảnh hưởng; concurrent mutation không tạo trùng giờ | PLANNED | Mới PG concurrent IT (`CountDownLatch`) | `FLOW-04`, `FLOW-06` | `OQ-12` |
| **E. Identity & UX** | `F00-T39..T40` | Hiển thị `Employee.full_name`; fallback trung thực khi thiếu hồ sơ `Employee` | PLANNED | Mở rộng `CruiseStaffServiceTest`, `EmployeeAccountServiceTest` + FE | `FLOW-06` | `OQ-13` |
| | `F00-T41..T43` | Phân trang/tìm/lọc; phạm vi chọn trang vs toàn tập; giữ draft khi đổi trang | PLANNED | FE Vitest + Playwright | `FLOW-01..06` | — |
| | `F00-T44..T46` | Chuẩn 24h `HH:mm` mọi locale; 00:00 & qua đêm `22:00–02:00`; timezone tàu/cảng | PLANNED | `ServiceOperatingHoursTest` + FE Vitest (`en-US`/`vi-VN`) | `FLOW-04` | — |
| | `F00-T47..T48` | Khả năng mở rộng 1/10/50/100 bản ghi; bàn phím & responsive desktop/tablet | PLANNED | FE Playwright | `FLOW-05`, `FLOW-09` | — |
| **F. Review, Security & Regression** | `F00-T49..T52` | HR→CRM trực tiếp; chặn CRM nộp thiếu; chặn OPS duyệt khi chưa nộp; chặn bản cũ (stale) | PLANNED | Mở rộng `StaffingWorkflowServiceTest` & `CruiseMainflowService` PG IT | `FLOW-07`, `FLOW-08` | `OQ-11` |
| | `F00-T53..T55` | Chặn cross-role, cross-cruise, tự duyệt (maker-checker) | PLANNED | Mở rộng `Flow02OperationsScopeTest` & security IT | `FLOW-07..09` | — |
| | `F00-T56..T57` | Trả có mục tiêu giữ việc hợp lệ; đổi tàu/gói vô hiệu hóa đúng phần bị ảnh hưởng | PLANNED | Mở rộng `CruiseServiceTest` & `StaffingWorkflowServiceTest` | `FLOW-07`, `FLOW-09` | `OQ-12` |
| | `F00-T58..T63` | Bảo toàn immutability template, FIXED/CUSTOM, thời lượng tour INT-01/R07, giá/entitlement gói, bảo vệ `ServiceRequest`, tách `APPROVE` với `SET_READY`/`openForSale` | PLANNED | Regression `TripScheduleVersionServiceTest`, `ScheduleMaterializationServiceTest`, `ServiceScheduleEditingTest`, `R01–R09` suites | `FLOW-09` | — |
| | `F00-T64..T65` | Tương thích dữ liệu vận hành MF4; cài mới sạch PG16 + nâng cấp Flyway checksum | PLANNED | `MigrationChecksumLockTest` + fresh PG16 full suite | `FLOW-09` | — |

### Q.3 Kịch bản E2E Tham chiếu (29 bước — dùng thống nhất cho `FLOW-01..09`)
- **Tập dữ liệu nhất quán:** Tàu `OceVie Star` (`ShipModel READY`, 2 boong `Deck 5` & `Deck 6`, 3 khu vực `SERVICE`: `Main Dining`, `Sky Bar`, `Pool Deck`; 2 máy POS vật lý sẵn có `POS-01` tại `Main Dining`, `POS-02` tại `Sky Bar`; chưa có POS tại `Pool Deck`), hành trình 3 ngày 2 đêm từ `TripScheduleVersion FINALIZED` (1 cảng ghé), 2 gói mẫu `PUBLISHED` (`Standard` gồm Buffet + Bar; `Deluxe` gồm Buffet + Bar + Pool + 1 Onboard Activity + 1 Shore Excursion), 8 nhân viên `ONBOARD_STAFF` có `Employee.full_name` tiếng Việt đầy đủ, 1 `SHIP_MANAGER`, 1 `CAPTAIN`.
- **Chuỗi 29 bước kiểm chứng:**
  1–3. CRM lập chuyến, gán tàu `OceVie Star`, chọn intent `Standard` + `Deluxe`, lưu budget, gửi hồ sơ (`G01` → `PENDING_ASM`).
  4–9. ASM vào Package Coverage thấy 3 dịch vụ thiếu (Buffet & Bar được gộp không trùng), bấm bổ sung batch (`G02`), cấu hình khung giờ 24h (`Buffet 08:00–12:00 (4 NV)`, `Bar 09:00–12:00 (3 NV)`, `Pool 10:00–14:00 (3 NV)`), cấu hình hoạt động/tour (thời lượng từ catalog), đề xuất boong theo lô (Batch SL), hoàn tất (`G03` → `PENDING_SHIP_REVIEW`).
  10–14. Ship Manager nhận hồ sơ, gán khu vực vật lý, **tái sử dụng `POS-01`/`POS-02`** (Case A), cấu hình bổ sung POS cho `Pool Deck` (Case B) rồi quay lại giữ ngữ cảnh, xác nhận hoàn tất (`G04` → `SENT_TO_HR`).
  15–23. HR nhận hồ sơ, gán **Điều hành vận hành** tách biệt **Thuyền trưởng** (`G05`), phân công nhân sự dịch vụ/hoạt động/tour → hệ thống phát hiện thiếu 2 NV lúc `10:00–12:00` → HR trả `ASM` điều chỉnh khung `Pool` sang `12:30–16:30` → đỉnh giảm xuống 7 NV → HR gán nhân viên phục vụ không chồng lấn → đạt `G06` → nộp **trực tiếp sang CRM** (`HR_SUBMITTED`, không qua Ship Manager lần 2).
  24–27. CRM mở Final Review Workspace đối chiếu đủ 3 bộ phận + chốt giá/gói thương mại → trình duyệt (`G07`) → OPS duyệt 1 lần mạch lạc (`G08`) → kiểm chứng `SET_READY` và `openForSale()` vẫn là các cổng tách biệt.
  28–29. Tạo chuyến khởi hành thứ 2 trên cùng tàu `OceVie Star` chứng minh cấu hình POS bền vững được tự động tái sử dụng; xác minh MF4 đọc đúng khu vực, POS và phân công ca của nhân viên.

---

## R. Open Decision Register (Sổ Quyết định Mở `OQ-01..14`)

| ID | Vấn đề cần quyết định | Bằng chứng mã nguồn | Các phương án | Khuyến nghị kỹ thuật | Đánh đổi | Pha ảnh hưởng | Trạng thái chặn |
|---|---|---|---|---|---|---|---|
| **OQ-01** | Những loại `FarePackageBenefit.inclusion` nào bắt buộc phải có trong `RequiredServices` của ASM? | `CruisePackageService.java` L370–383 (`INCLUDED`, `LIMITED_INCLUDED`, `OPTIONAL`, `NOT_INCLUDED`); `CruiseWorkHandoffService.java` L314 chỉ kiểm tra `INCLUDED`, `LIMITED_INCLUDED`. | A: Chỉ `INCLUDED` & `LIMITED_INCLUDED`. B: Bao gồm cả `OPTIONAL`. | **Phương án A** cho cổng chặn cứng `G02`; hiển thị `OPTIONAL` ở nhóm "Gợi ý/Tùy chọn" để ASM chủ động thêm nếu bán. | A tránh chặn cứng dịch vụ khách có thể không mua; B đảm bảo sẵn sàng 100% nhưng nặng định biên. | `FLOW-01` | **BLOCKING FLOW-01** |
| **OQ-02** | Mô hình nguồn chuẩn cho dịch vụ đã lên kế hoạch trên chuyến (bao gồm walk-in `requires_schedule=false`)? | `V1` L8692 (`StaffingPlannedOnboardService` chỉ đọc `ServiceSchedule`); `ServiceScheduleManagementService.java` L194 chặn `!requiresSchedule`. | A: Thêm bảng `CruisePlannedService` + cập nhật view. B: Tạo `ServiceSchedule` giả cho walk-in. | **Phương án A** — tách rõ kế hoạch dịch vụ khỏi slot đặt chỗ khách, chống nhân đôi đa gói (`UNIQUE(cruise_id, service_id)`). | Thêm 1 bảng gọn + 1 migration nhỏ, sạch kiến trúc. | `FLOW-01`, `FLOW-03`, `FLOW-04` | **Recommend-Ready** (cần duyệt trước `FLOW-01`) |
| **OQ-03** | CRM có dùng trực tiếp `FarePackageTemplateVersion(PUBLISHED)` làm Preliminary Package Intent ở Stage A không? | `CruisePackageService.java` L103–121 (`publishedShipTemplates(shipId)` đã cấp quyền `CRUISE_MANAGER`); `CruisePlanPackageSelectionService.java` L46 bị kẹt `CD-01`. | A: Lưu `CruisePackageIntent(cruise_id, template_version_id)`. B: Cho CRM tạo sẵn `DepartureFarePackage DRAFT`. | **Phương án A** — gọn nhất, không tạo vòng đời thương mại thứ hai, giữ nguyên `ASM` là maker của `DepartureFarePackage` & giá. | Cần 1 bước đồng bộ khi ASM khởi tạo `DepartureFarePackage` từ intent. | `FLOW-01` | **BLOCKING FLOW-01** |
| **OQ-04** | Cơ chế tự động tạo/tái sử dụng `DepartureFarePackageBenefit` khi có nhiều occurrence hợp lệ? | `CruisePackageService.java` L268–294 (`bindBenefit`), L371–383. | A: Auto-bind cho `SERVICE` (1-1) và `ACTIVITY`/`EXCURSION` khi có đúng 1 occurrence; yêu cầu ASM chọn đích danh khi ≥ 2 occurrence. B: Tự chọn occurrence đầu tiên. | **Phương án A** (bắt buộc theo `FLOW-00 §8.3`: cấm tự chọn bừa occurrence đầu tiên). | Giảm ~90% thao tác thủ công mà vẫn 100% chính xác entitlement. | `FLOW-01` | **Resolved by Rule** (xác nhận lại khi chốt `FLOW-01`) |
| **OQ-05** | `SHIP_MANAGER` trong `CruiseStaff` đã đại diện cho "người điều hành vận hành trên tàu" chưa, hay cần một `role_in_cruise` riêng? | `CruiseStaffService.java` L49–59 (`ALLOWED_ASSIGNMENT_ROLES` gồm `CAPTAIN`, `DECK_OFFICER`, `SHIP_MANAGER`, `ONBOARD_STAFF`, `ACTIVITY_SERVICE_MANAGER`, `TOUR_GUIDE`, `PORT_COORDINATOR`, `BOOKING_AGENT`, `FINANCE_OFFICER`). | A: Dùng `SHIP_MANAGER` làm điều hành vận hành chuyến (tách hẳn `CAPTAIN`). B: Thêm `role_in_cruise = 'VOYAGE_OPS_LEAD'` phạm vi chuyến (không thêm global RBAC role). | **Phương án A** nếu `SHIP_MANAGER` đảm nhận điều hành chuyến thực tế; **Phương án B** nếu công ty tách Quản lý kỹ thuật tàu với Điều hành dịch vụ trên tàu. | A không đổi enum/quyền hiện có; B phản ánh đúng chức danh nhưng cần định rõ quyền trên MF4. | `FLOW-06` | **BLOCKING FLOW-06** |
| **OQ-06** | Cách bootstrap khi chuyến chưa có `SHIP_MANAGER` để tránh deadlock Stage C ↔ Stage D? | `CruiseWorkHandoffService.java` L275–293 (`STAFFING_SHIP_MANAGER_NEEDED`); `StaffingWorkflowService.java` L315–330 (`cruisesWithoutShipManager`). | A: Tự gợi ý/gán từ `Ship.created_by_ship_manager_id` (nếu hợp lệ & không trùng lịch) + giữ cảnh báo HR gán sớm qua `cruisesWithoutShipManager`. B: Bắt HR gán trước Stage A. | **Phương án A** — không tạo thêm vòng HR bắt buộc, giải quyết deadlock ngay. | Cần kiểm tra xung đột lịch khi gợi ý manager của tàu. | `FLOW-03`, `FLOW-06` | **Recommend-Ready** |
| **OQ-07** | Khu vực dịch vụ onboard nào bắt buộc có POS và ngoại lệ nào được duyệt? | `StaffingWorkflowService.java` L958–960 (`StaffingActiveArea` bắt buộc có POS với `'SERVICE_READ'`). | A: Mọi khu vực `SERVICE` phục vụ dịch vụ onboard đều cần POS `SERVICE_READ` (trừ dịch vụ bờ `cruise_stop_id IS NOT NULL`). B: Thêm cờ `Service.requires_pos` cho dịch vụ miễn phí/walk-in không bán tại quầy. | Giữ **Phương án A** cho đến khi chủ sản phẩm phê duyệt cụ thể danh sách dịch vụ onboard miễn POS (tránh tự bịa ngoại lệ). | Chặt chẽ nhưng có thể đòi gán POS dùng chung cho khu vực không bán hàng. | `FLOW-03` | Non-blocking (mặc định A an toàn) |
| **OQ-08** | Phân biệt vị trí lắp đặt vật lý POS bền vững với quan hệ quyền truy cập khu vực? | `V1` L7395 (`PosTerminal.area_object_id NOT NULL`) & L7410 (`PosTerminalArea(terminal_id, area_object_id, enabled)`). | A: Dùng `PosTerminal.area_object_id` làm **vị trí vật lý cố định** (chỉ đổi qua thao tác thủ công có audit) và `PosTerminalArea` làm **quan hệ truy cập khu vực**. | **Phương án A** — khớp 100% cấu trúc schema hiện hữu, không phải thay đổi cardinality DB. | Rõ ràng, tương thích ngược hoàn toàn. | `FLOW-03` | **Resolved by Schema** |
| **OQ-09** | `ServiceSchedule` có thể mở rộng để đại diện cho Operational Window hay cần bảng riêng? | `ServiceScheduleManagementService.java` L172–269; `CruiseStaffWorkWindow` (`V1` L4145). | A: Mở rộng `ServiceSchedule` thêm `window_kind ('OPERATIONAL'\|'RESERVATION')`, `parent_window_id`, cho phép `location` nullable trước Stage C. B: Tạo bảng mới `CruiseServiceOperationalWindow`. | **Phương án A** — tái sử dụng toàn bộ `shiftForCruise()`, `ServiceOperatingHours`, `CruiseStaffWorkWindow`, giảm gấp đôi độ phức tạp sync. | Cần filter `window_kind='RESERVATION'` ở các endpoint đặt chỗ khách hàng. | `FLOW-04`, `FLOW-06` | **Recommend-Ready** (chốt cùng `FLOW-04` & `FLOW-06`) |
| **OQ-10** | Làm sao hỗ trợ `HR_SUBMITTED → PLANNER_CONFIRMED` trực tiếp mà vẫn bảo toàn lịch sử `SHIP_CONFIRMED`? | `V1` L8775–8779 (`V2` check constraint **đã không đòi `ship_confirmed_by`**); `StaffingWorkflowService.java` L1065–1087, L1387. | A: Cập nhật logic `V2` trong Java cho phép `HR_SUBMITTED → PLANNER_CONFIRMED` (vẫn chấp nhận `SHIP_CONFIRMED → PLANNER_CONFIRMED` cho bản cũ đang nằm ở `SHIP_CONFIRMED`). B: Thêm `workflow_version = 'V3'`. | **Phương án A** — không cần migration DB cho `StaffingRequest`, giữ nguyên 100% dữ liệu lịch sử. | Đơn giản, rủi ro migration = 0; cần cập nhật phụ lục `RG-12` trong Decision Log. | `FLOW-07` | **Recommend-Ready** |
| **OQ-11** | Phê duyệt nào là trùng lặp cần gộp và cổng nào là quyết định tách biệt? | `StaffingWorkflowService.transitionV2(OPS_APPROVED)` vs `CruiseMainflowService.transition(APPROVE)` vs `SET_READY` vs `openForSale()`. | A: **Gộp** `StaffingRequest.OPS_APPROVED` đồng bộ nguyên tử bên trong `CruiseMainflowService.transition(APPROVE)` (và `PLANNER_CONFIRMED` trong `SUBMIT`), **giữ tách biệt** `SET_READY` và `openForSale()`. B: Giữ 2 thao tác duyệt OPS riêng biệt. | **Phương án A** — xóa hoàn toàn việc OPS phải duyệt 2 lần cho cùng 1 hồ sơ chuyến, đồng thời bảo toàn tuyệt đối ranh giới `APPROVED ≠ READY ≠ OPEN_FOR_SALE` (`RG-04`). | Yêu cầu giao dịch nguyên tử (rollback cả hai nếu 1 bên lỗi). | `FLOW-07`, `FLOW-08` | **BLOCKING FLOW-07/08** |
| **OQ-12** | Vô hiệu hóa có mục tiêu (targeted invalidation) khi trả hồ sơ để bảo toàn phân công hợp lệ? | `StaffingWorkflowService.java` L870–913 (`clearSyncedAssignmentsOnReturn` đang xóa sạch toàn bộ). | A: Khi `HR_RETURN_SHIP` / `SHIP_RETURN_ASM` / `CRM_RETURN_*`, đánh dấu `stale` các phân công phụ thuộc khu vực/dịch vụ/giờ thay đổi thay vì xóa trắng toàn bộ. B: Giữ xóa trắng. | **Phương án A** (theo `DATA-BR-02`). | Cần theo dõi tập `affectedServiceIds`/`affectedAreaIds` khi trả hoặc khi lưu thay đổi. | `FLOW-06`, `FLOW-07` | **Recommend-Ready** |
| **OQ-13** | Fallback hiển thị khi tài khoản nhân viên legacy không có bản ghi `Employee`? | `CruiseStaffService.java` L388; `Employee` table (`V1` L4513). | A: `"Chưa cập nhật họ tên"` kèm phụ chú `email/username` trong ngoặc hoặc cột phụ. B: Tách tên từ phần trước `@` của email. | **Phương án A** (bắt buộc theo `FLOW-00 §14.6`: cấm bịa tên từ chuỗi email). | Trung thực dữ liệu 100%. | `FLOW-06` | **Resolved by Rule** |
| **OQ-14** | Mức độ cưỡng chế ưu tiên gán Điều hành vận hành chuyến ở HR? | `FLOW-00 §14.1`. | A: Ưu tiên hiển thị ở Section 1 (cho phép HR lưu nháp các phần khác tự do), **chặn cứng ở cổng `G05` khi bấm `HR_SUBMITTED`**. B: Khóa không cho sửa bảng nhân viên dịch vụ cho tới khi gán xong điều hành. | **Phương án A** — linh hoạt tác nghiệp HR nhưng đảm bảo 100% không thể hoàn tất nếu thiếu điều hành. | Tránh trải nghiệm gò bó khi HR muốn gán song song. | `FLOW-06` | **Recommend-Ready** |

---

## S. Implementation Roadmap (`FLOW-01` through `FLOW-09` — Kế hoạch, Chưa Thực thi)

| Pha | Mục tiêu (Objective) | Phạm vi chính xác (Scope) | Phụ thuộc | FE Files | BE Classes / Methods | Thay đổi API / Schema / UX | Tiêu chí Nghiệm thu & Exit Gate |
|---|---|---|---|---|---|---|---|
| **FLOW-01** | **CRM → ASM & Package Coverage** | Giải quyết `CD-01`, `CD-05`; Preliminary Package Intent; tính `MissingServices`; bổ sung batch; auto-bind an toàn; cổng `G01` & `G02`. | Chốt `OQ-01`, `OQ-02`, `OQ-03`, `OQ-04` + sync `origin/main` | `PlanPackageSelection.tsx`, `CruisePrograms.tsx`, `plan-packages.ts`, mới `PackageCoverageWorkspace.tsx` | `CruisePlanPackageSelectionService`, `CruisePackageService`, `CruiseWorkHandoffService`, mới `PackageCoverageService` | API: `/package-intents`, `/package-coverage`, `/supplement`; DB: `V19` (`CruisePackageIntent`, `CruisePlannedService`); UX: Coverage table phân trang + batch add | PASS `F00-T07..T17`; `CruiseWorkHandoffServiceTest` + PG IT xanh; không vỡ entitlement/giá gói (`F00-T61`). |
| **FLOW-02** | **Service Location Batch Workspace** | Giải quyết `UX-BR-04`, `SL-BR-01`; chuyển `ServiceLocationRequests.tsx` thành batch `DataTable`, bulk deck, Drawer ghi chú, atomic batch submit. | `FLOW-01` (chia sẻ `CruisePlannedService`) | `ServiceLocationRequests.tsx`, `ServiceLocations.module.css`, `service-location-selection.ts` | `CruiseServiceLocationController`, `CruiseServiceLocationService.proposeBatch()` | API: `POST /cruise/{id}/service-locations/batch`; DB: không đổi; UX: bỏ form lặp, phân trang bảng đã gửi/trả lại | PASS `F00-T18..T21`; `CruiseServiceLocationServiceTest` + FE Vitest/Playwright xanh. |
| **FLOW-03** | **Ship Placement & Persistent POS** | Giải quyết `CD-03`, `CD-06`, `POS-BR-01..04`; đặt khu vực vật lý hợp nhất SL; tái sử dụng POS; khôi phục thiếu POS; di dời POS thủ công + audit; cổng `G04`. | `FLOW-01`, `FLOW-02`, chốt `OQ-06`, `OQ-07` | `StaffingV2.tsx` (phần Ship Manager), `ship-review.ts`, `ServiceLocationInboxPage.tsx` | `StaffingWorkflowService` (`placeV2`, `reviewDetails`, `validShipPlanFingerprint`), `PosService.relocateTerminal()` | API: đồng bộ SL trong `placeService()`, endpoint relocate POS; DB: cập nhật view `StaffingPlannedOnboardService`; UX: bảng khu vực/POS phân trang | PASS `F00-T06`, `F00-T22..T26`; `StaffingWorkflowServiceTest` + PG IT xanh; bảo toàn `UX-06`. |
| **FLOW-04** | **Serving Windows & 24-hour Time** | Giải quyết `CD-02`, `SW-BR-01..04`, `UX-BR-03`; tách Operational Window vs Reservation Slot; sweep-line concurrent demand; chuẩn hóa 24h `HH:mm` toàn bộ 44 tệp WebAdmin. | `FLOW-02`, `FLOW-03`, chốt `OQ-09` *(thiết kế đồng bộ cùng `FLOW-06`)* | `journey-time.ts`, `ServiceHoursEditor.tsx`, `ServiceSchedules.tsx`, `CruiseDateTimeFields.tsx`, `PlanDrawers.tsx`, mới `Time24Field`/`DateTime24Field` + timeline | `ServiceScheduleManagementService`, mới `StaffingDemandCalculator`, `CruiseWorkHandoffService` | API: mở rộng window & `demandSummary`; DB: `V20` (`ServiceSchedule.window_kind`, nullable onboard `location`); UX: Day timeline + paginated table + 24h | PASS `F00-T27`, `F00-T32..T34`, `F00-T44..T46`; `ServiceOperatingHoursTest`, `ServiceScheduleEditingTest`, `StaffingDemandCalculatorTest` xanh. |
| **FLOW-05** | **Activity, Shore Excursion & Package UX/UI** | Tối ưu đa bản ghi (phân trang, tìm, lọc, Drawer, timeline) cho Activity, Shore Excursion và Package workspaces; bảo toàn `INT-01`/`R07` & `FIXED/CUSTOM`. | `FLOW-01`, `FLOW-04` | `CruisePrograms.tsx`, `CruiseActivityEditor.tsx`, `ScopedProgramEditor.tsx`, `TripSchedulePage.tsx`, `DeparturePackageManager.tsx` | `CruiseScopedProgramsController`, `ItineraryProgramService` (chỉ thêm pagination query nếu cần) | API: thêm `page/size/keyword` tùy chọn; DB: không đổi; UX: bảng phân trang + nhóm theo cảng ghé | PASS `F00-T41..T43`, `F00-T47..T48`, `F00-T58..T60`; không vỡ `TripScheduleVersionServiceTest` & `R07`. |
| **FLOW-06** | **HR, Operational Leadership & Flexible Staffing** | Giải quyết `HR-BR-01..05`, `UX-BR-02`; ưu tiên điều hành chuyến tách `CAPTAIN`; gán linh hoạt theo khung giờ `[start, end)`; tên thật `Employee.full_name`; cổng `G05` & `G06`. | `FLOW-04`, chốt `OQ-05`, `OQ-13`, `OQ-14` | `StaffingV2.tsx` (phần HR), `CruiseStaffAssignments.tsx`, `StaffingInboxPage.tsx`, `staffing-api.ts`, `cruise-staff-api.ts` | `CruiseStaffService`, `CruiseStaffWorkService`, `StaffingWorkflowService` (`assignNeed`, `assignServiceNeed`, `needsCovered`, `staffRoster`) | API: `window-assignments` + phân trang candidates + trả `fullName`; DB: `V21` (`CruiseStaffDuty.service_schedule_id`); UX: Leadership-first + tên thật | PASS `F00-T28..T31`, `F00-T35..T40`; `CruiseStaffServiceTest`, `CruiseStaffWorkServiceTest`, concurrent PG IT xanh. |
| **FLOW-07** | **CRM Final Review & Integrated Handoff** | Giải quyết `FLOW-BR-04`, `CRM-BR-01`, `DATA-BR-02`; chuyển thẳng `HR_SUBMITTED → CRM`; bỏ bắt buộc SM lần 2; Final Review Workspace; trả có mục tiêu (`HR_RETURN_ASM`, targeted invalidation); cổng `G07`. | `FLOW-01..06`, chốt `OQ-10`, `OQ-11`, `OQ-12` | `CruisePlanWorkspace.tsx`, `CruisePlanReview.tsx`, `StaffingV2.tsx`, `StaffingInboxPage.tsx` | `StaffingWorkflowService` (`transitionV2`, `inbox`, `pipeline`, `ready`), `CruiseMainflowService` | API: cập nhật transition & inbox routing; DB: không đổi bảng cũ (bảo toàn `SHIP_CONFIRMED`); UX: Integrated Review summary-first | PASS `F00-T03..T05`, `F00-T49..T50`, `F00-T56..T57`; cập nhật phụ lục `RG-12` trong Decision Log. |
| **FLOW-08** | **OPS Approval & Readiness Integration** | Giải quyết `CD-04`, `OPS-BR-01`; đồng bộ nguyên tử `OPS_APPROVED` + `CruisePlanReview.APPROVE` cho cùng phiên bản; bảo toàn maker-checker & tách biệt `SET_READY`/`openForSale`; cổng `G08`. | `FLOW-07`, chốt `OQ-11` | `CruisePlanReview.tsx`, `CruisePlanQueuePage.tsx`, `OperationsPlanningTasks.tsx` | `CruiseMainflowService.transition(APPROVE)`, `StaffingWorkflowService.ready()` | API: điều phối nguyên tử trong `/plan-review/APPROVE`; DB: không đổi; UX: 1 nút duyệt mạch lạc kèm cảnh báo stale | PASS `F00-T51..T55`, `F00-T62..T63`; `Flow02OperationsScopeTest` + PG IT xanh. |
| **FLOW-09** | **Cross-Role E2E & Final Acceptance** | Chạy trọn bộ kịch bản E2E 29 bước trên PG16 + trình duyệt thật, hồi quy toàn bộ `R00–R09` + `INT-01`, kiểm tra bảo mật, tương thích MF4 & clean install Flyway. | `FLOW-01..08` | Toàn bộ Playwright E2E + build WebAdmin/WebBooking | Toàn bộ PG16 IT + `MigrationChecksumLockTest` | Đóng băng tài liệu & báo cáo nghiệm thu cuối | PASS `F00-T01..T65` & E2E 29 bước; zero regression trên `R00–R09`; sẵn sàng release. |

---

## T. Git & Integration Safety Plan (Kế hoạch An toàn Git & Tích hợp)

1. **Bảo toàn tuyệt đối công việc hiện có (`R00–R09`):** Không `git reset`, `git clean`, `git stash drop`, hay `git pull --rebase` mù quáng lên working tree hiện tại.
2. **Chiến lược nhánh an toàn trước khi bắt đầu `FLOW-01` (do chủ dự án/người vận hành xác nhận thực thi):**
   - Tạo nhánh lưu trữ kết quả `R00–R09` đã nghiệm thu (vd `release/mf1-mf3-r00-r09`) trên cả `CASMS_Backend` và `CASMS_Frontend`.
   - Tại `CASMS_Backend`: đối chiếu 4 commit mới trên `origin/main` (`995b229`, `f1adbce`, `5dbb2b3`, `086e2a7`) và giải quyết xung đột duy nhất ở `.github/workflows/operational-master-data.yml` (giữ nguyên CI/CD sản xuất).
   - Từ baseline đã đồng bộ đó, mở nhánh chiến dịch `feat/flow-realignment` (hoặc từng nhánh pha `feat/flow-01`..`feat/flow-09` gộp tuần tự theo đồ thị phụ thuộc `FLOW-01 → 02 → 03 → 04 → 05/06 → 07 → 08 → 09`).
3. **Bảo toàn test & xử lý migration an toàn:**
   - Mọi migration mới bắt đầu từ `V19__...sql` (forward-only), luôn chạy `MigrationChecksumLockTest` + cài mới sạch trên PostgreSQL 16 (`-Duser.timezone=UTC`) và không bao giờ chạm vào `V1..V18` hay database production/shared.
   - Tài liệu QA/báo cáo lưu tập trung tại `CASMS_Frontend/reports/flow-realignment/`; không rải tệp nháp vào thư mục mã nguồn sản phẩm.
   - Không tự động commit, push, merge hay deploy nếu chưa có lệnh rõ ràng từ chủ dự án.

---

## Kết luận Sẵn sàng (Readiness Verdict)

**`FLOW-00 FINAL NOT READY — BUSINESS DECISION REQUIRED.`**

*(Lý do tường minh: Toàn bộ 32/32 hạng mục audit & thiết kế kiến trúc của FLOW-00 đã hoàn tất có bằng chứng mã nguồn; tuy nhiên `FLOW-01` và các pha phụ thuộc cần chủ sản phẩm xác nhận ngắn gọn 4 quyết định nghiệp vụ `OQ-01`, `OQ-03`, `OQ-05`, `OQ-11` — đã có khuyến nghị cụ thể tại Mục R — và hợp nhất working tree `R00–R09` với `origin/main` trước khi mở triển khai `FLOW-01`.)*
