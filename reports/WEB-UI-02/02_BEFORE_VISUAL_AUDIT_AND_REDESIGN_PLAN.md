# 02 — GATE V0 BEFORE Direct Vision Audit & Master Prompt 2 Redesign Plan

**Scope:** Direct multimodal visual inspection of all **281 / 281** raw BEFORE PNG screenshots captured from production builds (`e7ea8c9f`) against local `be01a` (`127.0.0.1:8080`, PG17.12 + HF03 + Flyway V52).

## 1. Verified Functional & Visual Strengths (Preserve in Redesign)
- **OceVie Brand Identity:** Warm sand `#FAF8F5` canvas, deep maritime navy `#0B2A4A` primary actions, crisp Vietnamese typography, and luxury Ha Long bay photography on WebBooking (`WB-HOME-01`, `WB-CRUISES`, `WB-CRUISE-DETAIL`).
- **F08 & F09 Functional Integrity Visually Confirmed:**
  - `ADM-OV-ADMIN` (`catalog_partial_warning`): amber 4th tile `— mẫu · 12 hạng` + `"Dữ liệu thư viện tàu chưa tải đủ"`.
  - `FIN-OV` (`summary_partial_warning`): amber banner + row 2 `"Không tải được hàng đợi chi phí chờ xác minh"` with `"Chưa rõ"` pill (never `0` or `"Đã sạch"`), canonical V52 `725.283.500 ₫` unpaid payable.
  - `OPS-OV` (`weather_error_partial`): amber 4th tile `0+ cảnh báo (thiếu)` + `"Dữ liệu thời tiết chưa đủ"`.
  - `ASM-OV` (`partial_status_warning`): `Đang chạy` tab preserved without false auto-switch + explicit retry notice.
  - `FIN-OPS` (`stale_error_503`): high-contrast red banner + zero stale/fake `0 ₫` cards.
- **Post-Merge `93837a35` Dashboards & `/my-trips`:** Strong domain-driven information architecture across all 8 WebAdmin role dashboards (`FIN-OV` grouped revenue/cost/profit chart, `OPS-OV` 7-day Gantt, `STAFF-OV` 100% check-in donut ring, `SUP-OV` payment progress bar) and WebBooking `/my-trips` unified upcoming boarding pass + live SVG ISO-18004 QR code (`WB-TRIP-DETAIL__qr_modal`).

## 2. Prioritized Concrete Visual UI/UX Defects Discovered (Targets for Prompt 2)

| Priority | Defect Pattern | Exact Affected Screens / Files | Planned Fix in Master Prompt 2 |
|---|---|---|---|
| **P0-UI** | **Sticky right action column overlap & clipping at `1280x800`** | `FIN-OPS` (`tab_costs`, `tab_settlements`), `OPS-PORTS`, `SUP-MENUS`, `SHIP-FLEET-DETAIL` (`tab_devices`) — `AdminUI` `DataTable` / `FinanceOperationsPage.tsx`, `PortsPage.tsx`, `SupplierWorkspacePage.tsx`, `ShipsWorkspacePage.tsx` | Replace tight sticky-column collision with responsive horizontal scroll wrapper + subtle scroll shadow, compact overflow action menu (`ActionOverflowMenu`) at `<=1366px`, and balanced min-widths. |
| **P0-UI** | **Stray trailing `—` dash on all Dashboard KPI tiles** | All 8 WebAdmin role dashboards (`DashboardPrimitives.tsx#KpiTile` / `Dashboard.module.css`) | Remove unintended empty-trend `—` fallback so KPI values render cleanly (`2806 / 3180`, `5,1 tỷ ₫`, `174,6 tr ₫`) without wrapping onto a second line at `1280x800` or doubling (`— —`). |
| **P1-UI** | **Left master-rail tab clipping at `1280x800`** | `ASM-OV` (`ActivityServiceOverviewView.tsx`) — 4th tab `"Tất cả"` cut off (`"Tấ"`) | Tighten tab padding/gap or enable clean segmented pill wrapping/overflow inside master rail at `<=1366px`. |
| **P1-UI** | **Fixed-width role filter pill truncation** | `CM-ASSIGN` (`AssignmentCandidatesPage.tsx`) & `CM-STUDIO` (`tab_resources`) — `"Quản lý hoạt động và dịch"` missing `"vụ"` | Allow `width: auto; max-width: 100%` on static role display chip so full Vietnamese role name renders untruncated. |
| **P1-UI** | **Filter bars wrapping awkwardly to 2 rows at `1280x800`** | `ADM-USERS`, `ASM-CRUISES-LIST`, `ASM-SUPPLIERS-LIST`, `CM-CRUISES-LIST`, `CM-ROUTELEGS`, `FIN-CONTRACTS-LIST`, `OPS-CRUISES-LIST`, `OPS-ROUTELEGS` | Introduce compact responsive CSS grid filter toolbar with collapsible advanced filter popover at `1280px`. |
| **P1-UI** | **Pre-existing `[side-tab]` accent borders** | `Dashboard.module.css` (e.g., `STAFF-OV` active stop card), `FleetWorkspace.module.css` | Replace side-tab accent bar with full subtle border + soft teal tint + leading status badge/icon per craft-floor guidelines. |
| **P2-UI** | **Subtle partial-error UX gaps** | `OPS-OV` right `"Thời tiết"` tab empty copy when `weatherSummary.isPartial` with `0` loaded alerts; `SUP-OV-SHORE` 4th KPI tile indicator on shore `503`; `ADM-AUTH-EXPIRED` contextual session-expired notice on `/login` | Surface explicit partial/unavailable badges inside the right Weather tab, Shore KPI tile, and `/login?expired=1` notice. |
| **P2-UI** | **Microcopy & table header consistency** | Unlabelled trailing action `<th>` headers (`ADM-CABINTYPES`, `ADM-USERS`, `ASM-ACTIVITIES`, `FIN-OPS`, `OPS-FLEET-LIST`, `SUP-PRODUCTS/MENUS/OFFERINGS/TEAMS`); `OPS-FLEET-DETAIL` T-3 read-only `"Thao tác"` header; `CM/OPS-TEMPLATES-DETAIL` raw uppercase regulation codes (`ONBOARD-SAFETY`, `SHORE-TIME`, `CHECKIN`); `SUP-SHORE-CONF` header `(40)` vs pill `(20)` | Standardize `"Thao tác"` / `"Thời điểm kiểm tra"` headers, localize regulation code tags, align total count pill with server total, and upgrade desktop `1920x1080` auth screens + native file upload input (`ADM-MODELS__upload_modal`) with branded OceVie editorial split layout & dropzone. |
