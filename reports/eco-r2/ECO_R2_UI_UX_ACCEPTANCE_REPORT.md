# ECO-R2 — UI/UX & Terminology Acceptance Report

**Standard Applied:** OceVie Web Design System (`design-systems/ocevie/DESIGN.md`, `tokens.css`) + ECO-R2-FE-05 Business Terminology Standard.

## 1. Visual Hierarchy & Progressive Disclosure
- **1. Tổng quan hiệu quả kinh tế:** 2×2 KPI summary (`Doanh thu dự kiến`, `Chi phí dự kiến`, `Lợi nhuận dự kiến`, `Tỷ suất lợi nhuận`) with tabular numerals, semantic profit coloring paired with numeric sign, and single `Làm mới dự toán` action.
- **2. Phương án dự báo:** 4 stacked cards (`Cơ cấu cabin dự kiến`, `Số gói dịch vụ dự kiến`, `Ngân sách vận hành`, `Khách tối thiểu vận hành`), each showing effective value (or `Chưa xác định` when data is unavailable — never fake 0), calculation basis subtitle, status badge (`Tự động` / `Điều chỉnh thủ công`), `Khôi phục đề xuất` button when manual & editable, and `Điều chỉnh` button opening focused modal editor.
- **3. Cơ cấu doanh thu:** Horizontal breakdown bars for cabin, package, ancillary, and projected menu revenue.
- **4. Cơ cấu chi phí dự kiến:** 9 canonical business categories (`Tàu`, `Nhiên liệu`, `Cảng`, `Nhân lực`, `Dịch vụ`, `Hoạt động`, `Bảo hiểm`, `Thiết bị`, `Chi phí khác`) rendered directly from Backend `costCategories` reconciling to `projectedCostVnd`, with collapsible `<details>` for supply breakdown and manual cost lines.
- **5. Điều kiện kinh tế cần rà soát:** Consolidates server blockers, break-even vs minimum operational passengers milestone bar (clearly separated), and actionable warnings.

## 2. Terminology Compliance
- Zero raw technical tokens (`AUTO`, `MANUAL`, `READY`, `INCOMPLETE`, `CRM`, `ASM`, `HR`, `OPS`, `V3`, `DTO`, `Payload`, `Snapshot`) exposed in user-facing copy of `CrmEconomics.tsx` and `CrmDossierSummary.tsx`.
- All labels follow the Vietnamese mapping table in ECO-R2-FE-05 (`Đề xuất tự động` / `Tự động`, `Điều chỉnh thủ công`, `Khôi phục đề xuất`, `Cơ cấu cabin dự kiến`, `Ngân sách vận hành`, `Điểm hòa vốn`, `Khách tối thiểu vận hành`, `Phần đóng góp bù chi phí cố định`).

## 3. Accessibility & Responsive Behavior
- Semantic `<section>`, `<article>`, `<dl>`, `<details>`, `aria-label`, and visible labels preserved on all controls.
- Responsive CSS grid rules (`60rem` tablet, `30rem` narrow viewport) prevent overflow and preserve tabular numeric alignment.
