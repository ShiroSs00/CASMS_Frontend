# OceVie Mobile Design System (`CASMS_MobileApp` — V5.2 Ocean Journey & Horizon Flow)

> Mobile-scoped design & motion contract for **OceVie Onboard Companion** (Passenger Experience/Operate) and **OceVie Service POS** (Operational Device & Crew Surface).
> Built on `src/design-system/tokens.ts`, `src/constants/ocevie.ts`, and `src/constants/motion.ts`. Single unified design system; zero competing UI kits.

## 1. Visual Direction: "Ocean Journey" & Two Operational Modes

1. **OceVie Onboard Companion (Passenger, Experience / Operate):**
   - Audience: cruise passenger using a phone one-handed on deck, in cabin, or at check-in.
   - Core jobs: inspect current voyage, cabin, and check-in status at a glance in the Voyage Pass (`Chuyến đi`), open Boarding QR immediately above the fold, follow the SVG maritime route timeline (`Lịch trình`), browse eligible services/packages (`Dịch vụ`), inspect deck map (`Bản đồ tàu`), verify booking breakdown, and manage account (`Tài khoản`).
   - Navigation: 4 anchored safe-area bottom tabs (`Chuyến đi`, `Lịch trình`, `Dịch vụ`, `Tài khoản`) with a measured UI-thread gliding pill indicator and single titled top header (`PassengerScaffold`).

2. **OceVie Service POS & Operations (Staff / Device, Operate):**
   - Audience: authorized service counter / onboard staff operating a paired `X-Pos-Device-Token` POS device (`/pos-device`) or authorized operational role (`/operations`).
   - Core jobs: fast, unambiguous step sequence (Service -> Enabled Menu Product -> Quantity Stepper 1..100 -> Scan QR + Read-only Snapshot Preview -> Explicit Confirm), separate connection vs catalog readiness indicators, truthful online confirmed vs saved locally vs uncertain/review states, and zero decorative motion slowing down work.
   - Navigation: dedicated operational top bar (`PassengerScaffold surface="operational"`), high-contrast navy segmented controls (`#0B2A4A` track + `#F8F6EC` text + gold active pill).

## 2. Semantic Color Tokens (`src/design-system/tokens.ts`)

- **Light Mode:** Pearl canvas (`#F8F6EC`), White surface (`#FFFFFF`), Deep Ocean Navy primary (`#0B2A4A`), Ocean Teal accent (`#0E6B7A`), Champagne Gold hairline/badge accent (`#D4AF37`, never used as body text on light backgrounds), Disabled (`#E4EAEB` / `#5C707F`).
- **Dark Mode:** Midnight canvas (`#061523`), Slate surface (`#0E253A`), Pearl text (`#F5F4EC`), Luminous Teal action (`#5FC6CC`), Disabled (`#163046` / `#8FA8BA`).
- **Status Tokens:** Semantic `success`, `warning`, `error`, `info`, `neutral` always paired with icon and Vietnamese text label; all text >= 4.5:1 contrast, non-text/large >= 3:1.

## 3. Signature Motion: "Horizon Flow" (`src/constants/motion.ts`)

| ID | Trigger | Implementation & Timing | Reduced-Motion & Truth Rules |
|---|---|---|---|
| **M01** | First mount on Login / Home | `HorizonLineReveal` (SVG wave + compass mark) + `VoyageEntrance` (6–12dp, 250–310ms) | Plays once per mount, no splash delay, no loop; instant static when Reduce Motion enabled |
| **M02** | Main bottom tab / segmented switch | `PassengerNavigation` & `SlidingSegmentedControl` (measured width, 210–220ms `easeInOut`, `cancelAnimation` on rapid tap) | Instant snap when Reduce Motion enabled; selected route synced immediately |
| **M03** | Press / select service, product, filter | `TactilePressable` (scale `0.98`, 95ms in, non-overshoot spring out) + `hapticSelection` | Zero scale travel under Reduce Motion; hitbox unchanged |
| **M04** | Detail sheet open / dismiss | `PassengerSheet` (Reanimated + Gesture Handler pan on handle zone, velocity projection, 280ms in / 210ms out) | Instant visibility under Reduce Motion; respects `dismissible=false` confirmation lock |
| **M05** | Itinerary route timeline | `JourneyPathConnector` (`react-native-svg` solid departed / dashed upcoming + compass tick) + bounded reveal | Reflects authoritative stop status only; never animates continuously on scroll |
| **M06** | Voyage switch, service filters, qty stepper | Bounded `SPRING_LAYOUT_TRANSITION` + `FadeIn(160ms)` + instant qty stepper | Immediate scope invalidation on voyage switch; no stagger across long lists |
| **M07** | Authoritative server POS capture / reversal / sync completed | Original `ocevie-horizon-check.json` Lottie one-shot (480ms) via `LottieFeedback` + `hapticSuccess` | Never fires before authoritative server response; never used for local-only offline save |
| **M08** | Offline saved locally / syncing / uncertain / error | Distinct local-save icon + `hapticRecognition` (no server-success Lottie); honest `—` if journal unavailable | Stops when unfocused/inactive; errors readable inline immediately |
| **M09** | QR / camera | Static high-contrast QR with quiet zone (zero animation on QR); camera unmounts on blur/background; single scan lock | `hapticRecognition` once on scan; read-only snapshot preview |

## 4. Typography, Spacing, Accessibility & Imagery

- **Spacing:** Strict 4/8pt grid (`4 / 8 / 12 / 16 / 20 / 24 / 32 dp`), mobile gutter 16–20 dp.
- **Typography:** System font with full Vietnamese diacritics, `tabular-nums` for VND/dates/counts, scales cleanly at `font_scale` 1.0–1.3x.
- **Touch targets:** Minimum `48×48dp` on Android (`controls.touch = 48`).
- **Imagery:** `expo-image` with `memory-disk` cache and `180ms` fade, using only authorized repo/server assets (`src/assets/media.ts`) and `expo-linear-gradient` scrims.
