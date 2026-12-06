# CASMS — MF1 → MF2 Test Data Manifest

- **Ngày lập**: `2026-12-06`
- **FE Branch / HEAD**: `feat/mf1-fe-01-master-data-integrity` (`a15efede514d19629b588d0c1c80cff015593323` + MF1-FE-01 local changes)
- **BE Branch / HEAD**: `main` (`91cbb3af51d42e7b15f4f7d4e56bd9caf05484cf`)
- **Trạng thái thu thập runtime**: `BLOCKED_ENVIRONMENT`
  - Local Backend (`127.0.0.1:8080`): Không khả dụng (`TcpTestSucceeded = False`).
  - Local WebAdmin (`127.0.0.1:5174`): Không khả dụng (`TcpTestSucceeded = False`).
  - Private credential fixture (`%LOCALAPPDATA%\CASMS\dataset-private\seed-state.local.json` và `CASMS_DEMO_CREDENTIALS_FILE`): Không tồn tại (`False`).

> **Nguyên tắc toàn vẹn dữ liệu**: Không tự tạo UUID giả để hoàn thành manifest. Toàn bộ định danh runtime dưới đây được ghi `NOT_VERIFIED` cho đến khi thực thi đọc thật từ môi trường development/test có Backend và bộ credential hợp lệ.

---

## Bảng dữ liệu đầu vào MF1 sẵn sàng cho MF2

| Nhóm dữ liệu | Định danh / Trường cần thu thập | Nguồn API Authoritative (BE) | Điều kiện đủ chuẩn MF2 | Giá trị thực tế | Trạng thái |
|---|---|---|---|---|---|
| **Ship** | `shipId`, `shipCode`, `status` | `GET /api/ships` | `status = ACTIVE`, không archived, không trùng lịch | — | `NOT_VERIFIED` |
| **Ship Model** | `shipModelId`, `status` | `GET /api/ships/{shipId}/3d-configuration` | Mô hình `READY`, liên kết đúng `shipId` | — | `NOT_VERIFIED` |
| **Cabin Type & Physical Cabins** | `cabinType`, `cabinId[]`, `deckId[]`, `maxOccupancy` | `GET /api/decks`, `GET /api/cabins` | Tối thiểu 1 boong + 1 cabin hoạt động; có giá tham chiếu theo đêm V3 | — | `NOT_VERIFIED` |
| **Area** | `areaId[]`, `kind`, `classification`, `deckId` | `GET /api/ships/{shipId}/areas` | Thuộc mô hình `READY` của đúng `shipId`; phân loại rõ `SERVICE` / `ACTIVITY` | — | `NOT_VERIFIED` |
| **POS Terminal** | `terminalId[]`, `areaId`, `enabled`, `permissions` | `GET /api/ships/{shipId}/areas` / POS endpoints | `enabled = true`, gắn đúng `areaId` và có `SERVICE_READ` cho dịch vụ | — | `NOT_VERIFIED` |
| **Service Catalog** | `serviceId[]`, `unit`, `currency`, `status` | `GET /api/servicepackage/services` | `status = ACTIVE`, có `duration`/`capacity` nếu `requiresSchedule = true` | — | `NOT_VERIFIED` |
| **Activity Catalog** | `activityId[]`, `status` | `GET /api/activities` | `status = ACTIVE` | — | `NOT_VERIFIED` |
| **Shore Excursion Catalog** | `definitionId[]`, `destinationId`, `supplierId`, `status` | `GET /api/shore-excursions` | `status = ACTIVE`, có `destinationId` hoạt động và `supplierId` đã xác minh | — | `NOT_VERIFIED` |
| **Supplier (External V3)** | `supplierId[]`, `engagementType`, `capabilities[]`, `status`, `verificationStatus` | `GET /api/suppliers/classifications` | `status = ACTIVE`, `verificationStatus = VERIFIED`, đủ capability (`ONBOARD_SERVICE`, `ONBOARD_ACTIVITY`, `SHORE_TOUR`, `CREW_SUPPLY`, `HOUSEKEEPING_CREW`, `INSURANCE`) | — | `NOT_VERIFIED` |
| **Supplier Contract** | `contractId[]`, `code`, `version`, `status`, `validFrom`, `validTo` | `GET /api/suppliers/{id}/contracts` | `status = ACTIVE`, khoảng `validFrom..validTo` bao phủ ngày chuyến MF2 | — | `NOT_VERIFIED` |
| **Supplier Offering** | `offeringId[]`, `code`, `unitCost`, `currency`, `costComponent` | `GET /api/suppliers/{id}/contracts/{contractId}/offerings` | Thuộc hợp đồng `ACTIVE`, đúng resource ID / `workforcePosition`, phân tách `ALL_IN` / `DIRECT_NON_LABOR` | — | `NOT_VERIFIED` |
| **Long-term Service Station** | `stationId[]`, `shipId`, `areaId`, `terminalId`, `placementReady` | `GET /api/suppliers/{id}/contracts/{contractId}/offerings/{offeringId}/stations` | Offering `LONG_TERM`, `placementReady = true` trên đúng tàu MF2 | — | `NOT_VERIFIED` |
| **External Workforce Roster** | `memberId[]`, `memberCode`, `positionCode` (`CAPTAIN`/`SHIP_CREW`/`HOUSEKEEPING`), `credentialValidUntil`, `status` | `GET /api/suppliers/{id}/workforce` | `status = ACTIVE`, `CAPTAIN` có chứng chỉ còn hạn vượt ngày kết thúc chuyến | — | `NOT_VERIFIED` |
| **Employee Accounts** | `employeeId[]`, `userId[]`, `roles[]`, `department`, `position`, `status` | `GET /api/employees`, `GET /api/employees/profile-options` | `status = ACTIVE`; Thuyền trưởng có `ONBOARD_STAFF` + `Hàng hải` + `Thuyền trưởng` (`captain_profile_verified` phía BE) | — | `NOT_VERIFIED` |
| **Tax Catalog** | `taxId[]`, `taxCode`, `rate`, `effectiveFrom`, `effectiveTo`, `active` | `GET /api/tax-rates` | `active = true`, có `VAT_CRUISE_FARE_EXCLUSIVE` hiệu lực tại ngày chuyến | — | `NOT_VERIFIED` |
| **Port Passenger Fees** | `feeId[]`, `portId`, `trafficScope`, `passengerScope`, `chargeEvent`, `amount`, `currencyCode`, `sourceKind`, `effectiveFrom`, `effectiveTo` | `GET /api/port-passenger-fees` | `active = true`, đủ cấu hình cho cảng khởi hành/ghé/kết thúc trong chuyến MF2 | — | `NOT_VERIFIED` |
| **Regulation Documents V3** | `documentId[]`, `documentCode`, `version`, `revision`, `scope`, `effectiveFrom`, `effectiveTo`, `status` | `GET /api/regulation-documents` | `status = PUBLISHED`, khoảng hiệu lực bao phủ ngày chuyến MF2 | — | `NOT_VERIFIED` |

---

## Khoảng thời gian hiệu lực mục tiêu cần đối chiếu khi chạy Live

Khi bật môi trường test local và điền manifest thực tế, toàn bộ các bản ghi có khoảng hiệu lực phải đồng nhất bao phủ cùng một cửa sổ ngày chuyến MF2 dự kiến (theo giờ Việt Nam `Asia/Ho_Chi_Minh`):
- Hợp đồng nhà cung cấp (`validFrom` ≤ ngày khởi hành và `validTo` ≥ ngày kết thúc).
- Chứng chỉ thuyền trưởng/thuyền viên thuê ngoài (`credentialValidUntil` ≥ ngày kết thúc).
- Thuế (`effectiveFrom` ≤ ngày áp dụng < `effectiveTo` hoặc `effectiveTo = null`).
- Phí hành khách tại cảng (`effectiveFrom` ≤ ngày lượt ghé < `effectiveTo` hoặc `effectiveTo = null`).
- Văn bản quy định đã phát hành (`effectiveFrom` ≤ ngày áp dụng < `effectiveTo` hoặc `effectiveTo = null`).
