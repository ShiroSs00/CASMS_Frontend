# CASMS — R01 Implementation Report: Durable Hold Expiry Refund Recovery (`BK-RES-01`)

Date: 2026-12-02

## A. Root Cause and Design

- **Actual local baseline**:
  - `CASMS_Backend`: `1b1e40b96098fb0be7ce8309c8e1a82a48680fe4` (`main`, with local R00 changes preserved).
  - `CASMS_Frontend`: `0a3007ea5facd1faf7f136ad11a37c8c7ebdc939` (`main`).
- **Existing `afterCommit` failure window**:
  - `BookingService.releaseExpiredHolds()` cancelled expired `Draft` bookings (`BookingStatus.Cancelled`, `cancellationReason = 'HOLD_EXPIRED'`), released cabin assignments, cancelled contracts/installments, and registered a best-effort `TransactionSynchronization.afterCommit()` callback to call `RefundService.createRefundIsolated()`.
  - If the Backend JVM stopped between booking cancellation commit and `afterCommit` execution, or if `createRefundIsolated()` failed transiently, only an error log was written. Subsequent `findExpiredHoldBookings()` scans only queried `BookingStatus.Draft`, so the expired paid booking permanently lost its refund handoff.
- **Selected recovery architecture**:
  - **Persisted business records as the durable recovery source**: `Booking` (`Cancelled` + `cancellationReason = 'HOLD_EXPIRED'`), verified `Payment` (`Confirmed`, `onboardAccount IS NULL`, `Collect`, positive `confirmedAmount`, verified settlement evidence, matching currency, pre-expiry `confirmedAt <= holdExpiresAt`), and `Refund` (`idempotency_key` unique constraint with namespace `HOLD_EXPIRED:{bookingId}:{paymentId}`).
  - **Single source of truth (`HoldExpiryRefundRecoveryService`)**: Both the immediate `afterCommit()` trigger in `BookingService.createHoldExpiredRefunds()` and the periodic scheduled recovery in `PaymentScheduler.executeHoldExpiryRefundRecovery()` delegate to `HoldExpiryRefundRecoveryService`.
  - **Starvation-free cursor pagination**: `BookingRepository.findHoldExpiredRefundRecoveryCandidates(afterBookingId, Pageable)` orders stably by `b.bookingId ASC` with `(:afterBookingId IS NULL OR b.bookingId > :afterBookingId)`. Permanently invalid or reconciliation-blocked candidates cannot starve later eligible bookings, and resolved bookings never cause offset-shift skips.
- **Why recovery survives restart**:
  - Zero reliance on in-memory `Runnable`, `afterCommit`, thread-local state, or logs. After any JVM crash/restart, `PaymentScheduler.executeHoldExpiryRefundRecovery()` queries PostgreSQL directly for committed `HOLD_EXPIRED` bookings whose eligible `Confirmed` payments lack a `HOLD_EXPIRED:{bookingId}:{paymentId}` refund record.
- **Database migration**:
  - **Not required.** Existing `Booking`, `Payment`, and `Refund` columns plus the existing DB-level `UNIQUE NOT NULL` constraint on `Refund.idempotency_key` fully support durable recovery and concurrency safety without schema changes or new status enums.
- **Transaction and lock order**:
  - Outer batch/booking orchestration is non-transactional (no long-lived batch locks).
  - Each `(bookingId, paymentId)` runs in an independent `REQUIRES_NEW` transaction via `TransactionTemplate` (avoiding Spring self-invocation pitfalls and avoiding outer-to-inner lock self-deadlock).
  - Approved C02 lock order preserved: **`Booking` (`findByIdForUpdate`) -> `Payment` (`findByIdForUpdate`) -> `Refund`**.
  - `RefundService.createRefund()` (`@Transactional(REQUIRED)`) joins the active `REQUIRES_NEW` transaction, reusing all existing validation and `RefundBalance.remaining()` logic without duplication.
- **Impact on Booking, Payment, Refund, and Finance**:
  - Preserves `B01-DEC-EXPIRED-PAID` Option A unchanged (never extends hold, never resurrects cancelled booking, never auto-approves/disburses refunds, never reopens Finance-rejected refunds).
  - Separates `CREATED`, `EXISTING_VALID_HANDOFF`, `NO_ELIGIBLE_BALANCE`, `INELIGIBLE_PAYMENT`, `REQUIRES_FINANCE_RECONCILIATION` (missing settlement evidence or post-expiry late confirmation), `RECONCILIATION_CONFLICT`, and `RETRYABLE_FAILURE`.
  - WebAdmin `FinanceBookingsPage` / `RefundHistory` now displays an explicit OceVie warning notice (`"Đặt chỗ đã hết hạn và có khoản thanh toán được ghi nhận. Hồ sơ hoàn tiền chưa được xác nhận, cần đối soát."`) whenever a `HOLD_EXPIRED` paid booking has no verified refund record yet, and displays `refundId` + `originalPaymentId` on each refund card once created.

## B. Changed Files

| File path | Class / Method | Before | After | Reason | Downstream impact |
|---|---|---|---|---|---|
| `CASMS_Backend/src/main/java/com/casms/booking/repository/BookingRepository.java` | `findHoldExpiredRefundRecoveryCandidates` | Only `findExpiredHoldBookings()` (`Draft`) existed | Added bounded keyset-paginated query for `Cancelled` + `HOLD_EXPIRED` bookings with confirmed booking payments missing `HOLD_EXPIRED:{bookingId}:{paymentId}` refund | Durable discovery of missed/historical hold-expired refund handoffs without starvation | Read-only query; `findExpiredHoldBookings()` unchanged |
| `CASMS_Backend/src/main/java/com/casms/payment/service/HoldExpiryRefundRecoveryService.java` | New service (`recoverPendingHoldExpiredRefunds`, `recoverForBooking`, `recoverPaymentInTransaction`) | Logic embedded in `BookingService.createHoldExpiredRefunds()` with no durable retry | Dedicated recovery service using `TransactionTemplate(REQUIRES_NEW)`, C02 lock order (`Booking -> Payment -> Refund`), settlement-time boundary check, idempotency verification, and `RefundService.createRefund()` delegation | Single source of truth for immediate & periodic durable recovery | Reused by `BookingService` and `PaymentScheduler`; zero circular dependencies |
| `CASMS_Backend/src/main/java/com/casms/booking/service/BookingService.java` | `createHoldExpiredRefunds()` | Duplicated payment filter/balance calc and called `refundService.createRefundIsolated()` directly in `afterCommit` | Delegates `afterCommit` trigger to `holdExpiryRefundRecoveryService.recoverForBooking(bookingId)` | Removes duplicate financial logic and ensures failure remains recoverable | Atomic cancellation + cabin release preserved; hold TTL unchanged |
| `CASMS_Backend/src/main/java/com/casms/scheduler/PaymentScheduler.java` | `execute()`, `executeHoldExpiryRefundRecovery()`, `runHoldExpiryRefundRecovery()` | Only ran `releaseExpiredHolds()`, reminders, and overdue alerts inside `@Transactional` | Added non-transactional `@Scheduled executeHoldExpiryRefundRecovery()` + post-commit hook in `execute()` | Periodic durable recovery outside `runScan()` locks | Reminders and overdue alerts unchanged |
| `CASMS_Backend/src/test/java/com/casms/scheduler/PaymentSchedulerTest.java` | `runHoldExpiryRefundRecovery_DelegatesToRecoveryService` | Tested `runScan()` only | Added mock for `HoldExpiryRefundRecoveryService` and unit test for `runHoldExpiryRefundRecovery()` | R01-T20 scheduler regression | All 4 scheduler tests pass |
| `CASMS_Backend/src/test/java/com/casms/payment/service/HoldExpiryRefundRecoveryPostgresTest.java` | New PostgreSQL 16 integration & concurrency test suite | None | 11 PostgreSQL integration tests covering R01-T01 through R01-T19 (including 3-thread concurrent workers and Finance manual refund race) | Verifies real locking, transactions, rollback, and idempotency on PostgreSQL 16 | Opt-in via `CASMS_TEST_POSTGRES_URL` |
| `CASMS_Frontend/CASMS_WebAdmin/src/features/booking/pages/FinanceBookingsPage.tsx` | `FinanceWorkspace` (`RefundHistory` props) | Passed only `bookingId` and `onChanged` | Passes authoritative `bookingStatus`, `cancellationReason`, and `grossCollectedAmount` to `RefundHistory` | Enables Finance visibility of unresolved `HOLD_EXPIRED` paid bookings | Additive props only; no new API or permissions |
| `CASMS_Frontend/CASMS_WebAdmin/src/features/booking/components/RefundWorkspace.tsx` | `RefundHistory` | Showed generic empty text even when `HOLD_EXPIRED` paid booking had no refund | Shows OceVie warning `Notice` for unresolved `HOLD_EXPIRED` paid bookings; displays `refundId` and `originalPaymentId` on refund cards | Accurate Finance reconciliation visibility without false refund-created messaging | `CASMS_WebAdmin` build passes (`tsc -b && vite build`); WebBooking untouched |

## C. Test Results

| Test ID | Expected | Actual | Status | Evidence |
|---|---|---|---|---|
| **R01-T01** | Normal expiration cancels Draft, releases cabin, preserves payment, creates 1 `Refund.Requested` | Verified on PostgreSQL 16.16 | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t01_normalExpirationHandoff` |
| **R01-T02** | Refund failure after commit preserves cancellation & cabin release; candidate stays discoverable | Verified in PostgreSQL IT + Live E2E Phase 1 (`refund_count=0`, `active_cabin_assignments=0`) | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t02_t03_*` + Live E2E `BK-0017` |
| **R01-T03** | Restart Backend without in-memory callbacks -> recovery creates 1 `Refund.Requested` | Verified in PostgreSQL IT + Live E2E Phase 2 (real JVM stop/start + scheduled recovery) | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t02_t03_*` + Live E2E `baf8506a-9ffa-41d4-9ebd-20883eb1d929` |
| **R01-T04** | Crash between commit and `afterCommit` recovered by periodic scan | Verified on PostgreSQL 16.16 | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t04_t05_*` |
| **R01-T05** | Repeated scheduler runs create zero duplicate refunds | Verified in PostgreSQL IT + Live E2E (2 scheduled runs -> count `1`) | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t04_t05_*` + Live E2E `total_refunds_after_two_recovery_runs=1` |
| **R01-T06** | Concurrent recovery workers create 1 refund, no deadlock | 3 concurrent threads -> `totalCreated=1`, `retryableFailures=0`, DB count `1` | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t06_t07_*` |
| **R01-T07** | Immediate handoff vs periodic recovery concurrently -> 1 persisted refund | Verified in 3-thread race (`recoverForBooking` x2 + `runHoldExpiryRefundRecovery`) | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t06_t07_*` |
| **R01-T08** | Concurrent Finance manual refund vs recovery never over-reserves balance | Total non-rejected reserved amount strictly `<= 5,000,000 VND` (exact `5,000,000`) | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t08_*` |
| **R01-T09** | Existing partial refund caps expiry refund to remaining balance | `5,000,000 - 2,000,000` -> created expiry refund for `3,000,000 VND` | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t09_t10_*` |
| **R01-T10** | Fully reserved payment creates no zero-value refund | `noEligibleBalance=1`, no `HOLD_EXPIRED` refund created | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t09_t10_*` |
| **R01-T11** | Existing `Rejected` expiry refund is never reopened or bypassed | `existingValidHandoffs=1`, `refundRequestsCreated=0`, status remains `Rejected` | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t11_rejectedExpiryRefundNotReopened` |
| **R01-T12** | Multiple payments in 1 booking: 1 fails, 1 succeeds -> retry recovers failed without duplicating succeeded | First pass: `created=1, retryable=1`; second pass: `created=1`, total `2` | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t12_*` |
| **R01-T13** | Missing settlement evidence -> no auto-refund, classified `REQUIRES_FINANCE_RECONCILIATION` | `refundRequestsCreated=0`, outcome `REQUIRES_FINANCE_RECONCILIATION` | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t13_t14_t17_*` |
| **R01-T14** | Wrong currency payment -> no invalid refund created | Outcome `INELIGIBLE_PAYMENT`, no refund created | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t13_t14_t17_*` |
| **R01-T15** | Ordinary customer cancellation (`CUSTOMER_REQUESTED`) ignored by R01 | 0 refunds created | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t15_t16_*` |
| **R01-T16** | Legitimately `Confirmed` booking untouched | Status remains `Confirmed`, 0 refunds created | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t15_t16_*` |
| **R01-T17** | Post-expiry late payment (`confirmedAt > holdExpiresAt`) not converted to pre-expiry refund | Outcome `REQUIRES_FINANCE_RECONCILIATION`, 0 auto-refunds created | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t13_t14_t17_*` |
| **R01-T18** | Recovery transaction rollback leaves no partial refund; candidate stays recoverable | Verified via injected exception in `t02_t03_*`, `t12_*`, `t18_t19_*` | **PASS** | `HoldExpiryRefundRecoveryPostgresTest` (`11/11 PASS`) |
| **R01-T19** | Invalid candidate in batch does not starve later eligible candidates across pages | `pageSize=1` across invalid + valid candidates -> valid recovered, invalid untouched | **PASS** | `HoldExpiryRefundRecoveryPostgresTest.t18_t19_*` |
| **R01-T20** | Scheduler regression (hold release, reminders, overdue alerts, recovery delegation) + `RefundServiceTest` | `PaymentSchedulerTest` (4/4) + `RefundServiceTest` (5/5) PASS | **PASS** | Maven Surefire `Tests run: 20, Failures: 0, Errors: 0, Skipped: 0` |
| **Live E2E** | Full 22-step journey on isolated PG16 + Backend restart + Chromium WebAdmin (`:5174`) & WebBooking (`:5173`) | All 22 steps verified (unresolved notice before restart -> JVM restart -> scheduled recovery x2 -> single `Refund.Requested` in WebAdmin -> Cancelled in WebBooking -> resurrection rejected) | **PASS** | Playwright Chromium + PostgreSQL 16.16 evidence in Section D |

## D. Financial Evidence (Mandatory Live Recovery Journey)

- **bookingId**: `27be5021-626c-4663-a287-6283b8cb55e5` (`bookingReference`: `BK-0017`)
- **bookingStatus**: `Cancelled`
- **cancellationReason**: `HOLD_EXPIRED`
- **holdExpiresAt**: `2026-12-02T01:43:38.501151Z` *(original at creation: `2026-12-02T02:14:19.592973400Z`)*
- **Original paymentId**: `a4d51d72-c135-4596-8606-c2f138fd715c` *(posted via `POST /api/payment/process` + `POST /api/payment/{id}/confirm`, `internal_receipt_reference = RCPT-R01-E2E-001`)*
- **Verified settled amount**: `4230000.0000`
- **Currency**: `VND`
- **Refund idempotency key**: `HOLD_EXPIRED:27be5021-626c-4663-a287-6283b8cb55e5:a4d51d72-c135-4596-8606-c2f138fd715c`
- **Refund ID**: `baf8506a-9ffa-41d4-9ebd-20883eb1d929`
- **Refund count**: `0` before restart (after controlled failure injection); `1` after Backend restart and two scheduled recovery runs
- **Actual refund status**: `Requested`
- **Inventory release evidence**: `active_cabin_assignments = 0` for `BK-0017` (cabin `1001` released upon `HOLD_EXPIRED` cancellation)
- **Browser & resurrection evidence**:
  - WebAdmin before restart: `hasUnresolvedNotice: true`, `hasFalseRefundCard: false`
  - WebAdmin after restart: `hasRefundId: true`, `hasOriginalPaymentId: true`, `hasAmount: true`, `hasCurrency: true`, `hasUnresolvedNoticeGone: true`
  - WebBooking after restart: `bookingRefVisible: true`, `showsCancelled: true`, `showsHoldExpiredNotice: true`, `showsPaidAmount: true`, `noAcceptContractButton: true`, `noPayNowButton: true`
  - Resurrection API checks: `POST /api/payment/process` -> `422 BOOKING_CANCELLED`; `POST /api/booking/{id}/contract/accept` -> `400`; `finalBookingStatus = Cancelled`

## E. Final Acceptance

- **Implementation status**: **COMPLETE**
- **Acceptance status**: **PASS** (all mandatory Backend PostgreSQL 16 integration/concurrency tests `R01-T01..T20`, `CASMS_WebAdmin` build, and the 22-step live browser + Backend restart recovery journey passed with persisted PostgreSQL and Chromium evidence; R00 changes preserved; zero MobileApp/migration/production-DB modifications; no commit/push performed).
