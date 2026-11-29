# Runbook demo CASMS — tàu mới đến mở bán

Phạm vi: Web Admin, backend PostgreSQL và trang khám phá/chọn gói của Web Booking. Dừng ở hiển thị công khai; không tạo booking, thanh toán hoặc check-in.

## Chuẩn bị và khởi động

Yêu cầu môi trường đã dùng: Windows, Java 21, Maven, Node 24, npm 11, Python và PostgreSQL 16. Giữ thư mục `design-systems/ocevie` cùng hai web app. Dùng file cấu hình local hiện có, không chép bí mật vào Git hoặc báo cáo.

1. Kiểm tra PostgreSQL local đang chạy và `.env.local` của backend trỏ đúng database demo `casms` ở localhost.
2. Tại repository Backend, chạy `python scripts/casms_dataset.py start --build`. Helper chỉ chấp nhận localhost/casms, kiểm tra cổng 8080, tắt email/thanh toán ngoài và không seed dữ liệu. Nếu backend do helper quản lý đang chạy, dừng bằng `python scripts/casms_dataset.py stop` trước khi build lại.
3. Tại `CASMS_WebAdmin`, chạy `npm run dev` — `http://127.0.0.1:5174`.
4. Tại `CASMS_WebBooking`, chạy `npm run dev` — `http://127.0.0.1:5173`.
5. Dùng tài khoản demo riêng cho từng vai trò. Kịch bản đọc thông tin đăng nhập từ `CASMS_DEMO_CREDENTIALS_FILE`, biến môi trường theo vai trò, hoặc file riêng ở `%LOCALAPPDATA%/CASMS/dataset-private/seed-state.local.json`. Không có mật khẩu mặc định trong test. Tài khoản `OPS_REVIEWER` phải khác tài khoản Operations đã soạn thuế/phí và vẫn có vai trò `OPERATIONS_MANAGER` thực.

## Demo qua giao diện

Mỗi vai trò dùng một browser context/profile riêng. Đăng nhập bằng UI, kiểm tra vai trò trong `/auth/me`. Giữ nguyên ID tàu và chuyến mới xuyên suốt.

1. Admin: mở loại tàu Carnival Conquest, đối chiếu hồ sơ và mô hình 3D đang sẵn sàng.
2. Quản lý tàu: tạo tàu vật lý từ đúng loại tàu; nhập tên riêng, IMO hợp lệ, ngày bàn giao, quốc gia đăng ký, đơn vị và kỳ hạn đăng kiểm. Xác nhận tạo; ghi ID thật trên URL và kiểm tra mô hình 3D của tàu mới.
3. Admin: ở Khu vực dịch vụ của tàu mới, gắn dịch vụ Trà chiều Hải Vân vào khu vực và đăng ký thiết bị POS cho khu vực đó. Mã kích hoạt được che mặc định; không đưa mã vào ảnh/log chia sẻ.
4. CRM: tạo khung chuyến mới, chọn nội địa/miền Bắc/chuyến ngắn; lập hai ngày. Chọn cảng đi Hạ Long, ngày 1 trên biển và chặng trả khách ngày 2 tại Hạ Long. Nhập mốc cập/rời cảng, thời gian trả khách, hạn trở lại và điểm tham quan được cảng phục vụ. Thêm tour bờ từ nguồn phù hợp, rồi chốt lịch trình.
5. CRM: tạo chuyến mới từ chính phiên bản vừa chốt; chọn tàu mới, ngày tương lai không trùng lịch nhân sự, 10 khách dự kiến. Ghi ID chuyến, khung và phiên bản nguồn.
6. CRM: tùy chỉnh thời gian nhận đặt chỗ/hướng dẫn bằng UI để ngày demo nằm trong khoảng nhận đặt chỗ. Nhập ngân sách 500.000.000 VND theo fixture QA, lưu và bắt đầu chuẩn bị.
7. HR: mở Phân công quản lý tàu, tìm đúng chuyến mới, chọn tài khoản Quản lý tàu và phân công.
8. ASM: nhận yêu cầu đúng chuyến. Thêm hoạt động Sắc Việt giữa Đại Dương tại phòng sinh hoạt phù hợp, 10 chỗ, 1 nhân sự, 11:00–13:00 ngày 1. Mở liên kết Điều hành và xác nhận Mở đăng ký cho lần hoạt động đó.
9. ASM: cập nhật số chỗ và giá tour bờ 500.000 VND theo fixture QA. Thêm lịch phục vụ trà chiều, 10 chỗ, 1 nhân sự, 15:00–16:00; đề nghị bố trí tại khu vực đã gắn dịch vụ trên đúng tàu mới.
10. ASM: tạo/phát hành mẫu gói mới từ tàu mới và hạng cabin có thật; thêm quyền lợi hoạt động giới hạn một lần tham gia, có yêu cầu đăng ký. Quản lý tàu xác nhận mapping cabin thực tế của hạng đó.
11. ASM: thêm gói vào chuyến, đặt thời gian bán trong cửa sổ nhận đặt chỗ, liên kết đúng lần hoạt động của chuyến, tạo giá nháp và Gửi giá vào hồ sơ. Các lượt nghiệm thu dùng 3.900.000 VND/người từ fixture QA Hạ Long hiện có; đây không phải giá mặc định của sản phẩm.
12. ASM: nhập tóm tắt và Hoàn tất chương trình.
13. Quản lý tàu: xác nhận đề nghị bố trí dịch vụ, mở đúng phương án khu vực/nhân sự; chọn khu vực mở, POS và dịch vụ có thật, lưu và chuyển HR.
14. HR: phân công nhân viên dịch vụ. Hệ thống tự bổ sung người này vào danh sách nhân sự chuyến theo nghiệp vụ hiện có; không thêm trùng. Phân ca hoạt động và tour bờ, xác nhận 1/1 cho mỗi ca, rồi gửi Quản lý tàu.
15. Quản lý tàu: kiểm tra bản mới được đồng bộ, Xác nhận phương án sau phân công. CRM rà soát và gửi Operations. Operations duyệt phương án nhân sự.
16. CRM: vào Hoàn thiện & nộp hồ sơ; chọn đúng gói và phiên bản giá đã gửi, lưu lựa chọn; gửi yêu cầu cấu hình thuế/phí.
17. Operations soạn: mở hàng chờ Thuế và phí cảng, chọn đúng chuyến. Nhập quyết định thuế/phí cùng lý do/căn cứ. Fixture local hiện có dùng Không áp dụng với lý do QA tổng hợp không phát sinh nghĩa vụ thật; không dùng quyết định này cho giao dịch thực.
18. CRM: chờ hồ sơ tự cập nhật, nhập bằng chứng chuẩn bị và Gửi duyệt. Không dùng F5 để vượt qua lỗi đồng bộ.
19. Operations reviewer độc lập: mở đúng hồ sơ vừa nhận, đối chiếu tàu/lịch/ngân sách/gói/giá/thuế phí và Phê duyệt kế hoạch. Người soạn thuế/phí không tự duyệt hồ sơ đó.
20. Reviewer: kiểm tra Điều kiện mở bán, Xác nhận sẵn sàng mở bán; sang Phạm vi mở bán và xác nhận Mở bán các gói đã chọn. Phê duyệt, sẵn sàng thương mại và mở bán là ba kết quả riêng.
21. Mở browser context ẩn danh tại Web Booking; tìm tên duy nhất của chuyến mới, mở chi tiết. Đối chiếu ID chuyến, tàu, ngày giờ, hạng cabin, giá 3.900.000 VND, quyền lợi và liên kết đặt đúng gói. Không bấm tiếp để tạo booking.

## Chạy lại an toàn và thu bằng chứng

Tại `CASMS_WebAdmin`:

```powershell
npx playwright test --config playwright/happy-path/playwright.config.ts ship-to-public-sale.spec.ts --repeat-each=3
npx playwright test --config playwright/happy-path/playwright.config.ts query-regression.spec.ts role-visual-audit.spec.ts
```

Kịch bản tạo tên/IMO/ID mới mỗi lượt và đọc lịch hiện có để chọn ngày không trùng; không đổi sang chuyến seed hoặc chèn kết quả bằng API/SQL. Không reset database giữa các lượt. Khôi phục màn hình bằng điều khiển của ứng dụng nếu cần; không tải lại trang để che lỗi.

Mỗi lượt có `run-state.json`, ảnh đúng vai trò, DOM, video, log HTTP đã rút gọn và trace đã che token/bí mật. Chỉ `outcome=PASSED_SHIP_TO_PUBLIC_SALE` sau khi tất cả context đã đóng và kiểm tra lỗi đã pass mới là lượt hoàn tất. Đối chiếu thêm trạng thái test trong JSON reporter; lượt lỗi không phải bằng chứng nghiệm thu.

Database reset cho regression được thay bằng cụm tạm: tại Backend chạy `python scripts/run_happy_path_postgres_tests.py`. Script chỉ tạo thư mục mới dưới `target`, kiểm tra cổng riêng 55475 trống, tạo database test, dừng đúng cụm đó ở `finally`. Không reset/chạm database demo. Không chạy các lệnh RESET/SEED cũ để làm nhanh happy path.

Tài liệu nghiệm thu và danh sách ID cuối nằm trong các báo cáo cùng thư mục này. Nếu có bước đỏ, giữ log/ID và xử lý nguyên nhân; không tính retry, skip hoặc chuyến thay thế là pass.
