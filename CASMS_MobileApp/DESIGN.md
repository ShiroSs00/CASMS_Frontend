# OceVie Mobile Design System (`CASMS_MobileApp` — V5.0)

> Mobile-scoped design contract for **OceVie Onboard Companion** (Passenger Companion) and **OceVie Service POS** (Operational Device & Crew Surface).
> Built on existing `src/design-system/tokens.ts` and `src/constants/ocevie.ts`. No second design library introduced.

## 1. Two Distinct Operational Surfaces

1. **OceVie Onboard Companion (Passenger, Operate mode):**
   - Audience: existing cruise passenger using a phone one-handed in sunlight, on deck, or at check-in.
   - Core jobs: know current voyage & cabin/check-in status in one glance via a compact Voyage Pass, open Boarding QR immediately above the fold, see next itinerary stop without truncation, inspect eligible services/entitlements, locate areas on deck, review booking breakdown (single authoritative cost section), manage profile/password via clean modal sheets.
   - Navigation: 4 stable bottom tabs anchored to the safe area (`Chuyến đi` / `home`, `Lịch trình` / `itinerary`, `Dịch vụ` / `services`, `Tài khoản` / `account`) with a single titled top header (`PassengerScaffold`). Subroutes (`/select-voyage`, `/passenger-qr`, `/ship-explorer`, `/passenger-packages`, `/passenger-bookings/[bookingId]`) open as detail screens with explicit Back affordance.

2. **OceVie Service POS & Operations (Staff/Device, Operate mode):**
   - Audience: authorized service counter / onboard staff operating a paired `X-Pos-Device-Token` POS device (`/pos-device`) or authorized operational role (`/operations`).
   - Core jobs: immediately see active authorized voyage & separate connection vs catalog readiness status, select named service & required enabled menu product from the verified signed snapshot (zero manual UUID entry), scan passenger QR with read-only non-authoritative snapshot preview, confirm usage & inspect truthful result/history, manage offline queue/sync and safe local unpair cleanly.
   - Navigation: dedicated operational top bar (`PassengerScaffold surface="operational"`) with explicit screen title, Back button, and live connectivity status — completely separate from Passenger tab navigation and auth/cache scope. High-contrast navy segmented controls (`#0B2A4A` track + `#F8F6EC` text + gold active pill) guarantee readability on light and dark operational canvases.

## 2. Semantic Color Tokens (`src/design-system/tokens.ts`)

- **Light Mode:** Pearl canvas (`#F8F6EC`), White card (`#FFFFFF`), Deep Navy primary action & text (`#0B2A4A`), Ocean Teal secondary accent (`#0E6B7A`), Champagne Gold hairline/badge accent (`#D4AF37`, never used as body text on light backgrounds).
- **Dark Mode:** Midnight canvas (`#061523`), Slate surface (`#0E253A`), Pearl text (`#F5F4EC`), Luminous Teal action (`#5FC6CC`).
- **Status Tokens:** Semantic `success`, `warning`, `error`, `info`, `neutral` always paired with icon and Vietnamese text label (never color-only).

## 3. Typography, Spacing & Touch Targets

- **Spacing rhythm:** 4 / 8 / 12 / 16 / 24 / 32 dp; horizontal screen gutter 16–20 dp.
- **Type scale:** System fonts with full Vietnamese diacritics; tabular numerals for amounts, counts, and timestamps; scales cleanly with Android `font_scale` (1.0–1.5x) without fixed-height text clipping.
- **Touch targets:** Minimum `48×48dp` on Android (`controls.touch = 48`) with `≥8dp` spacing between adjacent controls.

## 4. Accessibility & Motion Rules

- Honor `useMotionPreference()` (reduce-motion disables decorative entrance/parallax transitions).
- Every interactive control exposes explicit `accessibilityRole`, `accessibilityLabel`, and `accessibilityState` (`disabled`, `selected`, `expanded`).
- Raw technical inputs (POS bootstrap JSON) disable autocorrect, spellcheck, and autofill (`rawCode`) so Android IME never mutates JSON keys or URLs.
- Feedback banners (`StatusBanner`) appear inline near the triggered action and remain visible for errors/uncertain mutations until resolved.
- Destructive actions (`Hủy ghép nối cục bộ`, credential rotation/revocation) require explicit confirmation modal/sheet before execution.

## 5. Imagery & Truthfulness

- Use only authorized repository/server media (`src/assets/media.ts`). Never fabricate vessel photos, 3D models, fake balances, or live GPS positions.
- Always map backend enums (`D1/D2`, `ACTIVITY_SPACE`, `IN_PROGRESS`, `CHECKED_IN`, `CANCELLED`) via `src/lib/display-labels.ts` without mutating wire contract values.
