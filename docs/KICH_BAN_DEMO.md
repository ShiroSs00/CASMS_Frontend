# Kịch bản Demo Sản phẩm — OceVie (CASMS)

> **Hệ thống:** Cruise Administration and Service Management System (CASMS — OceVie)  
> **Phạm vi trình diễn:** Chuẩn bị chuyến & Xét duyệt hồ sơ (**Mainflow 2**), Đặt chỗ & Thanh toán (**Mainflow 3**), và Thủ tục Check-in trước chuyến  
> **Cập nhật lần cuối:** 11/12/2026 (UTC+7)  
> **Phiên bản mã nguồn (`main`):**
> - Frontend (`CASMS_Frontend`): `ec938e84` (đã merge `codex/defense-mf23-blockers`)
> - Backend (`CASMS_Backend`): `77950733` (đã merge `codex/defense-mf23-blockers`)

---

## 1. Mục tiêu & Thông điệp Trình diễn

**Lời mở đầu gợi ý (~40 giây):**
> *"Kính thưa hội đồng, nhóm xin giới thiệu **OceVie (CASMS)** — hệ thống quản trị và vận hành du thuyền kết nối xuyên suốt từ khâu lập lịch trình, chuẩn bị chuyến đa phòng ban cho đến mở bán, đặt chỗ, thanh toán và check-in hành khách. Trong phần demo hôm nay, chúng em tập trung trình diễn hai luồng cốt lõi: cách các bộ phận phối hợp trên cùng một hồ sơ chuyến trước khi mở bán (**Mainflow 2**), và hành trình khách hàng tìm chuyến, chọn cabin, nhận báo giá, giữ chỗ, thanh toán và làm thủ tục lên tàu (**Mainflow 3**)."*

Hệ thống gồm 4 ứng dụng theo vai trò:
- **Web Admin (`CASMS_WebAdmin`)**: Không gian nghiệp vụ cho đội ngũ vận hành (OPS, CRM, ASM, Tài chính, Quản lý tàu, Nhân sự, Nhân viên đặt chỗ & Check-in).
- **Web Booking (`CASMS_WebBooking`)**: Cổng tra cứu hải trình, xem mô hình tàu 3D, đặt chỗ và thanh toán dành cho khách hàng.
- **Mobile App / POS (`CASMS_MobileApp`)**: Phục vụ hành khách và điểm bán hàng trên tàu *(ngữ cảnh tổng thể, ngoài phạm vi live demo chính)*.

---

## 2. Môi trường, Dữ liệu & Tài khoản Demo

### 2.1. Hai chế độ môi trường

| Thành phần | Local Demo (Deterministic Seed) | Production / Deploy |
|---|---|---|
| **Web Admin** | `http://localhost:5174` | `https://adminocevie.vercel.app` |
| **Web Booking** | `http://localhost:5173` | `https://ocevie.vercel.app` |
| **Backend API** | `http://127.0.0.1:8080/api` | `https://fcraft.io.vn/api` |
| **Swagger UI** | `http://127.0.0.1:8080/api/swagger-ui.html` | — |
| **Khởi tạo dữ liệu** | Chạy `scripts/seed-demo-scenarios.ps1` trên DB `casms_demo` → sinh manifest `.casms-demo-state.json` | Sử dụng bộ dữ liệu QA được phân lập (`CR-0015`, `CR-0008`, `CR-0009`) |

> **Lưu ý triển khai:** Bản `main` mới nhất đã khắc phục lỗi `422 CAPTAIN_INCLUDED_IN_SHIP_CREW` (cho phép chọn gói `SHIP_CREW` đầy đủ có thuyền trưởng), lỗi tương thích snapshot ngân sách sau migration V68/V218, và giao diện thanh điều hướng dọc Hồ sơ xét duyệt (`CrmDossierNavigation`). Nếu môi trường production chưa deploy commit mới nhất, sử dụng **Local Demo** hoặc **Phương án dự phòng** ở Mục 5.

### 2.2. Thứ tự vai trò & Tài khoản trình diễn

> **Quy tắc thao tác:** Mở mỗi vai trò trên một browser profile / cửa sổ ẩn danh riêng hoặc đăng xuất rõ ràng trước khi đổi tài khoản. Kiểm tra đúng alias trên góc trên màn hình trước khi lưu. *(Tài khoản local demo được ghi tự động trong `.casms-demo-state.json` sau khi chạy seed; mật khẩu production không lưu trong tài liệu này).*

| STT | Alias tài khoản | Vai trò nghiệp vụ | Workspace chính | Trách nhiệm & Bàn giao |
|---|---|---|---|---|
| 1 | `operations_manager` / `ops_manager` | Quản lý vận hành (OPS) | `/operations/workforce-requirements`, `/operations/reviews` | Quản lý định biên nhân lực; duyệt hồ sơ cuối; xác nhận sẵn sàng & mở bán |
| 2 | `cruise_manager` | Quản lý lịch trình (CRM) | `/cruise-management/cruises` | Tạo chuyến từ lịch trình mẫu, cấu hình đội tàu & dự toán, điều phối & nộp hồ sơ xét duyệt |
| 3 | `activity_manager` | Quản lý dịch vụ & hoạt động (ASM) | `/asm/preparation` | Hoàn thiện chương trình, hoạt động, tour, menu, gói dịch vụ & bàn giao Tài chính |
| 4 | `finance_officer` | Nhân viên tài chính (Finance) | `/finance/insurance`, `/admin/staff/finance` | Xác nhận bảo hiểm cơ sở, bàn giao Quản lý tàu; theo dõi đối soát thanh toán |
| 5 | `ship_manager` | Quản lý tàu (Ship Manager) | `/ship-management/staffing-reviews` | Rà soát khu vực phục vụ, vị trí POS và phương án tàu |
| 6 | `hr_manager` | Quản lý nhân sự (HR) | `/hr/staffing` | Phân công nhân sự nội bộ đúng giai đoạn (không phân công lại nhân lực nhà cung cấp) |
| 7 | `booking_agent` | Nhân viên đặt chỗ & Quầy | `/booking-agent/bookings/cruises`, `/admin/staff/checkin` | Hỗ trợ đặt chỗ cho khách và thực hiện check-in tại quầy |
| 8 | `passenger` / `john.doe` | Khách hàng (Passenger) | Web Booking (`/cruises`, `/my-bookings/:id`) | Tìm chuyến, chọn cabin, báo giá, tạo booking, thanh toán VietQR & theo dõi hồ sơ |

### 2.3. Bộ dữ liệu Seed sẵn trên Local Demo (`casms_demo`)

Khi chạy `scripts/seed-demo-scenarios.ps1`, hệ thống tự động tạo 5 chuyến và 3 booking theo mốc thời gian thực (relative time):

| Mã kịch bản | Mã đối tượng | Trạng thái ban đầu | Mục đích demo |
|---|---|---|---|
| **Kịch bản A** | `DEMO-DRAFT` | `DRAFT` (`NOT_READY`) | Demo CRM cấu hình, kiểm tra dự toán & gửi chuẩn bị / nộp duyệt |
| **Kịch bản A** | `DEMO-REVIEW` | `SUBMITTED` (`NOT_READY`) | Demo OPS mở hàng đợi xét duyệt và phê duyệt hồ sơ |
| **Kịch bản B** | `DEMO-READY` | `APPROVED` (`READY`) | Demo OPS xác nhận điều kiện và bấm **Mở bán** (`OPEN_FOR_SALE`) |
| **Kịch bản B** | `DEMO-SALE` | `OPEN_FOR_SALE` (`READY`) | Demo khách hàng / Booking Agent tìm chuyến, chọn cabin, báo giá & đặt chỗ |
| **Kịch bản C** | `DEMO-PAY-01` | `Draft` (chờ thanh toán) | Demo thanh toán VietQR / SePay (khách `john.doe`, số tiền 13.000.000 VND) |
| **Kịch bản C** | `DEMO-PAID-01` | `Confirmed` (đã thanh toán) | Demo booking đã quyết toán thành công và đối soát sổ Tài chính |
| **Kịch bản D** | `DEMO-CHECKIN` + `DEMO-CHECKIN-01` | `Confirmed`, khởi hành sau 2 giờ | Demo check-in trong cửa sổ 3 giờ (2 khách: `Nguyen Van A` — `NotStarted`, `Jane Smith` — `InProgress`) |

---

## 3. Kịch bản Demo Chi tiết Từng Bước

### Phần 1 — Mainflow 2: Chuẩn bị Chuyến & Xét duyệt Hồ sơ (~7 phút)

#### Bước 1.1 — Định biên nhân lực (`ops_manager`)
- **Màn hình:** `/operations/workforce-requirements`
- **Thao tác:**
  1. Đối chiếu dòng định biên đang áp dụng (`APPROVED` / `EFFECTIVE`).
  2. Mở form **Tạo định biên**, nhập thông tin minh họa và bấm **Lưu bản nháp** (không bấm áp dụng).
  3. Reload trang để xác nhận bản nháp mới ở trạng thái `DRAFT`, không ghi đè định biên lịch sử đang có hiệu lực.
- **Điểm nhấn cho hội đồng:** Định biên có vòng đời độc lập; lịch sử định biên đã áp dụng luôn được bảo toàn bất biến.

#### Bước 1.2 — Tạo chuyến khởi hành từ Lịch trình mẫu (`cruise_manager`)
- **Màn hình:** `/cruise-management/cruises/new`
- **Thao tác:**
  1. Chọn lịch trình mẫu đã chốt (`TripScheduleVersion`).
  2. Chọn tàu phù hợp, nhập tên chuyến, ngày giờ khởi hành và số khách dự kiến.
  3. Bấm **Tạo chuyến khởi hành** → hệ thống tự tính thời điểm kết thúc dựa trên khung lịch trình và cấp mã chuyến chính thức.
  4. Mở tab **Lịch trình** để chỉ ra liên kết truy vết về `sourceVersionNumber` của lịch trình mẫu.
- **Điểm nhấn:** Một lịch trình mẫu có thể tái sử dụng cho nhiều chuyến khởi hành mà vẫn giữ nguyên truy vết phiên bản nguồn.

#### Bước 1.3 — Nhân lực nhà cung cấp & Dự toán kinh tế (`cruise_manager`)
- **Màn hình:** Chi tiết chuyến → tab **Nhân lực** & **Tổng quan (Dự toán kinh tế)**
- **Thao tác:**
  1. Mở phần **Nhân lực**: chỉ ra định biên tự động phân giải và gói đội tàu (`SHIP_CREW`) của nhà cung cấp (gồm cơ cấu chức danh và chi phí ước tính). Chọn đội tàu hợp lệ.
  2. Mở **Dự toán kinh tế chuyến** → phần **Cơ cấu cabin dự kiến**: bấm **Điều chỉnh**, thay đổi số lượng cabin dự báo (ví dụ tăng Ban công, giảm Hướng biển), nhập căn cứ và bấm **Lưu thay đổi**.
  3. Chỉ rõ chỉ nhóm cơ cấu cabin chuyển sang `MANUAL`, các nhóm còn lại vẫn giữ `AUTO`, doanh thu dự kiến được Backend tính lại ngay.
  4. Bấm **Khôi phục đề xuất** → hệ thống trả về cấu hình `AUTO` ban đầu.
  5. Mở **Phối hợp chuyến**: phân công 3 người phụ trách riêng biệt (`finance_officer`, `ship_manager`, `operations_manager`), lưu và kiểm tra điều kiện gửi yêu cầu chuẩn bị.
- **Lời thoại gợi ý:** *"Hệ thống tự động đề xuất cơ cấu phòng và doanh thu dự kiến từ quy mô khách; người quản lý có thể điều chỉnh giả định từng nhóm rồi khôi phục về đề xuất tự động bất cứ lúc nào. Điều chỉnh này chỉ phục vụ dự toán, không tác động tới giá bán hay tồn phòng thực tế."*

#### Bước 1.4 — Chuẩn bị Dịch vụ, Tài chính, Tàu & Nhân sự nội bộ
1. **ASM (`activity_manager`) — `/asm/preparation`:**
   - Mở chuyến được bàn giao, giới thiệu các mục: **Chương trình** (hoạt động, tour bờ, nguồn cung nội bộ/nhà cung cấp), **Menu & giá bán**, **Gói & giá**, và bước **Bàn giao sang Tài chính**.
2. **Finance (`finance_officer`) — `/finance/insurance`:**
   - Mở hồ sơ chuyến đúng người được phân công, kiểm tra trạng thái bàn giao và điều kiện **Xác nhận bảo hiểm cơ sở** trước khi chuyển sang Quản lý tàu.
3. **Ship Manager (`ship_manager`) — `/ship-management/staffing-reviews`:**
   - Kiểm tra bố trí khu vực phục vụ và thiết bị POS trên các boong tàu.
4. **HR (`hr_manager`) — `/hr/staffing`:**
   - Giới thiệu danh sách nhiệm vụ nhân sự nội bộ theo đúng giai đoạn cho phép.
   - **Điểm nhấn:** HR chỉ phân công nhân viên nội bộ, **không** phân công lại nhân lực thuộc gói nhà cung cấp và **không** tạo thêm cổng phê duyệt nhân lực tách rời.

#### Bước 1.5 — Hồ sơ xét duyệt tổng hợp, Phê duyệt & Mở bán (`cruise_manager` → `operations_manager`)
- **Màn hình:**
  - CRM: Chi tiết chuyến → **Hồ sơ xét duyệt** (13 mục điều hướng dọc: *Tóm tắt, Phương án kinh tế, Nhân lực và tiến độ, Nguồn cung, Bảo hiểm, Vị trí phục vụ và POS, Lịch trình, Chương trình, Menu và giá bán, Gói giá phòng và phí, Nhận đặt chỗ và hướng dẫn, Quy định, Lịch sử xét duyệt*).
  - OPS: `/admin/cruise-plan-reviews` (hoặc `/operations/reviews`) và màn hình kiểm tra mở bán (`DEMO-READY`).
- **Thao tác:**
  1. Ở CRM: đi lướt thanh điều hướng dọc Hồ sơ xét duyệt để cho hội đồng thấy toàn bộ dữ liệu đa phòng ban hội tụ về một hồ sơ duy nhất; nộp duyệt khi đủ điều kiện (`DEMO-DRAFT` / `DEMO-REVIEW`).
  2. Ở OPS: mở hồ sơ chờ duyệt (`DEMO-REVIEW`), xem tóm tắt và thực hiện **một quyết định phê duyệt duy nhất** cho toàn bộ hồ sơ.
  3. Chuyển sang chuyến đã sẵn sàng (`DEMO-READY`): chỉ rõ 3 mốc trạng thái tách biệt — **Phê duyệt hồ sơ (`APPROVED`) → Xác nhận sẵn sàng (`READY`) → Mở bán (`OPEN_FOR_SALE`)** — và thực hiện thao tác **Mở bán**.

---

### Phần 2 — Mainflow 3: Tìm chuyến, Chọn Cabin, Báo giá & Giữ chỗ (~3 phút)

- **Màn hình:**
  - Web Booking: `http://localhost:5173/cruises` → chi tiết `DEMO-SALE`
  - Hoặc Booking Agent: `/booking-agent/bookings/cruises`
- **Thao tác:**
  1. Đăng nhập tài khoản khách hàng (`passenger`) trên Web Booking.
  2. Tìm chuyến `DEMO-SALE` đang mở bán, mở trang chi tiết hải trình (xem lịch trình từng ngày, dịch vụ đi kèm, gói giá).
  3. Chọn số lượng hành khách, chọn hạng phòng / cabin cụ thể (có thể mở **Mô hình tàu 3D** để xem vị trí phòng trên boong) và chọn gói dịch vụ.
  4. Yêu cầu **Báo giá**: chỉ rõ tổng tiền (giá phòng, gói dịch vụ, thuế & phí cảng) do Backend tính toán tập trung.
  5. Nhập thông tin hành khách và bấm **Tạo đặt chỗ (Draft)** → nhận mã booking và thời hạn giữ chỗ (`hold expiry`).
- **Lời thoại gợi ý:** *"Hệ thống tách bạch ba bước: chọn cabin là chọn tài nguyên dự kiến, báo giá là kết quả tính tiền từ máy chủ, và chỉ khi tạo booking hợp lệ mới phát sinh giữ chỗ có thời hạn (hold)."*

---

### Phần 3 — Hợp đồng, Thanh toán VietQR / SePay & Đối soát (~2 phút)

- **Màn hình:**
  - Web Booking: `/my-bookings/<DEMO-PAY-01>` và `/my-bookings/<DEMO-PAID-01>`
  - Web Admin (Finance): `/admin/staff/finance`
- **Thao tác:**
  1. Mở booking `DEMO-PAY-01` (trạng thái `Draft` / chờ thanh toán): giới thiệu điều khoản hợp đồng, số tiền cần thanh toán và mã **VietQR** kèm nội dung chuyển khoản định danh (`CASMS DEMOPAY01F`).
  2. *(Trên Local Demo)*: Có thể kích hoạt webhook SePay mẫu hoặc mở ngay `DEMO-PAID-01` (đã thanh toán qua webhook SePay) để đối chiếu trạng thái chuyển sang **`Confirmed`**.
  3. Chuyển sang màn hình Tài chính (`/admin/staff/finance`): chỉ ra giao dịch đã ghi nhận khớp mã booking và số tiền.
- **Điểm nhấn:** Ảnh mã QR hoặc dòng dự kiến thu **không** tự xác nhận booking; `BookingService` chỉ xác nhận khi đủ các điều kiện: hợp đồng đã chấp nhận, khoản thu đã được xác thực, hold còn hạn và chuyến còn sức chứa.

---

### Phần 4 — Thủ tục Check-in Trước Chuyến (~1.5 phút)

- **Màn hình:** Web Admin (`booking_agent`) → `/admin/staff/checkin?cruiseId=<DEMO-CHECKIN>`
- **Thao tác:**
  1. Chọn chuyến `DEMO-CHECKIN` (khởi hành sau 2 giờ — đang nằm trong cửa sổ check-in 3 giờ).
  2. Tìm booking `DEMO-CHECKIN-01` với 2 hành khách:
     - `Jane Smith`: đang ở trạng thái `InProgress` (đã có thông tin liên hệ khẩn cấp) → hoàn tất thủ tục check-in.
     - `Nguyen Van A`: đang ở trạng thái `NotStarted` → demo bắt đầu check-in, nhập liên hệ khẩn cấp và xác nhận.
- **Điểm nhấn:** Hệ thống kiểm soát chặt cửa sổ thời gian check-in và phân biệt rõ giữa **Check-in** (xác nhận hồ sơ/điều kiện) với **Boarding** (ghi nhận lên tàu).

---

## 4. Phân bổ Thời lượng Theo Khung Bảo vệ

| Phiên bản | Phân bổ thời gian | Cách chạy |
|---|---|---|
| **5 phút (Rút gọn)** | 20s mở đầu • 2m45s MF2 • 1m15s MF3 • 40s tổng kết | Mở sẵn các tab `DEMO-DRAFT`, `DEMO-READY`, `DEMO-SALE`, `DEMO-PAID-01`; chỉ thực hiện 1 thao tác live mỗi luồng |
| **15 phút (Ưu tiên)** | 45s mở đầu • 45s kiến trúc & role • 7m MF2 • 3m MF3 • 2m thanh toán & check-in • 1m30s kết luận | Chạy đầy đủ 4 phần theo kịch bản ở Mục 3 trên môi trường Local Demo đã seed |
| **25 phút (Chuyên sâu)** | 1m mở đầu • 2m dữ liệu & phân quyền • 11m MF2 chi tiết từng role • 5m MF3 + 3D cabin • 3m thanh toán & check-in • 3m Q&A | Trình diễn thêm các case kiểm tra ràng buộc (validation, khôi phục dự toán, lịch sử định biên) |

---

## 5. Phương án Dự phòng (Fallback) Khi Có Sự cố

| Tình huống sự cố | Cách xử lý ngay trên sân khấu |
|---|---|
| **Mạng/Production chậm hoặc chưa deploy bản `main` mới nhất** | Chuyển ngay sang **Local Demo** (`localhost:5174` / `localhost:5173`) đã chạy `seed-demo-scenarios.ps1` trước giờ bảo vệ. |
| **Chưa kịp khởi động Local Demo, production gặp lỗi `422` đội tàu hoặc `500` ship review** | Dừng thao tác lưu, không retry liên tục; mở ảnh bằng chứng trong `CASMS_Backend/reports/defense-live-demo/screenshots/` và giải thích rõ bản fix đã được merge lên `main` (`77950733`). |
| **Danh sách chuyến public trên production trả rỗng (0 chuyến)** | Giải thích rõ Web Booking chỉ hiển thị chuyến đạt đủ điều kiện `OPEN_FOR_SALE` và nằm trong cửa sổ nhận đặt chỗ; chuyển sang `DEMO-SALE` trên Local Demo để tiếp tục chọn cabin & báo giá. |
| **Không nhận được webhook ngân hàng thật trong lúc demo** | Không tự đánh dấu thu tiền giả trên production; dùng `DEMO-PAID-01` đã quyết toán sẵn hoặc trình diễn quy trình đối soát trên Local Demo. |

---

## 6. Bộ Câu hỏi Bảo vệ (Q&A) Trọng tâm

1. **CASMS giải quyết bài toán gì?**  
   Kết nối lịch trình, nguồn lực tàu/nhân sự, dịch vụ, bảo hiểm và hồ sơ thương mại trên cùng một hồ sơ chuyến, đồng thời kiểm soát điều kiện bàn giao chặt chẽ trước khi mở bán và đặt chỗ.

2. **Vì sao tách nhân lực nội bộ và nhân lực nhà cung cấp?**  
   Nhân lực nhà cung cấp được quản lý theo gói hợp đồng và chi phí trọn gói; HR không phân công lại nhân sự của nhà cung cấp như nhân viên công ty. Nhu cầu nội bộ chỉ phát sinh từ các nhiệm vụ vận hành nội bộ phù hợp.

3. **Vì sao không có bước phê duyệt nhân lực riêng?**  
   Để tránh phân mảnh quyết định: HR vẫn hoàn thành nhiệm vụ bố trí đúng giai đoạn, nhưng toàn bộ phương án (kinh tế, nhân lực, dịch vụ, bảo hiểm, tàu) được hội tụ vào **Hồ sơ xét duyệt** để OPS ra một quyết định thống nhất.

4. **Phê duyệt hồ sơ có đồng nghĩa với Mở bán không?**  
   Không. **Phê duyệt (`APPROVED`)**, **Sẵn sàng (`READY`)** và **Mở bán (`OPEN_FOR_SALE`)** là ba trạng thái và điều kiện độc lập.

5. **Báo giá (Quote) có giữ cabin không? Hai khách cùng đặt 1 cabin thì xử lý thế nào?**  
   Báo giá không giữ cabin. Chỉ khi tạo booking draft hợp lệ mới phát sinh giữ chỗ có thời hạn (hold). Ở tầng Backend, `BookingService` sử dụng khóa tài nguyên và kiểm tra capacity trong transaction để tránh bán trùng.

6. **Nếu hết hạn giữ chỗ (hold expiry) hoặc tiền chuyển khoản đến trễ thì sao?**  
   Hệ thống giải phóng dung lượng cabin của draft hết hạn, không tự động gia hạn hay xác nhận booking nếu tiền về sau hạn hold; bằng chứng giao dịch vẫn được lưu để bộ phận Tài chính xử lý đối soát/hoàn tiền.

7. **Dự toán kinh tế tự động đến mức nào? Có chỉnh tay được không?**  
   Hệ thống tự đề xuất cơ cấu cabin và tính doanh thu dự kiến; người quản lý có thể chuyển từng nhóm sang `MANUAL` để thử kịch bản giả định rồi bấm **Khôi phục đề xuất** về `AUTO` mà không làm sai lệch giá bán thực tế.

8. **Check-in khác gì với Boarding (lên tàu)?**  
   Check-in là bước kiểm tra điều kiện hồ sơ, giấy tờ và liên hệ khẩn cấp trong cửa sổ trước giờ khởi hành; Boarding là sự kiện ghi nhận hành khách thực tế bước lên tàu.

---

**Lời kết gợi ý:**
> *"Tóm lại, giá trị cốt lõi của OceVie (CASMS) là đảm bảo mọi bộ phận cùng làm việc trên một nguồn dữ liệu liên kết, có điều kiện kiểm soát rõ ràng ở từng điểm bàn giao từ chuẩn bị chuyến đến khi khách hàng đặt chỗ và lên tàu. Nhóm xin cảm ơn hội đồng và rất mong nhận được câu hỏi, góp ý từ quý thầy cô."*
