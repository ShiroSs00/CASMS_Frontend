# CASMS — R02 Implementation Report: Refund Concurrency & Duplicate Settlement Evidence (`FIN-RES-01`)

Date: 2026-12-02

## A. Root Cause

- **Baseline**:
  - `CASMS_Backend`: `1b1e40b96098fb0be7ce8309c8e1a82a48680fe4` (`main`, preserving local R00 & R01 changes).
  - `CASMS_Frontend`: `0a3007ea5facd1faf7f136ad11a37c8c7ebdc939` (`main`, preserving local R01 changes).
- **Affected methods & verified concurrency window**:
  - `RefundService.completeRefund()` previously locked only the target `Refund` row (`refundRepository.findByIdForUpdate(refundId)`), checked sibling `Completed` refunds in memory via `findByOriginalPayment_PaymentIdOrderByRequestedAtDesc()`, and saved `Completed` status + `processor_or_receipt_reference`.
  - Two concurrent `completeRefund()` transactions for different `Refund` rows belonging to the **same** `original_payment_id` acquired different `Refund` row locks, both observed zero conflicting `Completed` refunds, and could both commit the same payout reference (especially when no applicable invoice existed to incidentally serialize them).
  - `approveRefund()` and `rejectRefund()` similarly locked only the `Refund` row, while `createRefund()` locked only `Payment` (without `Booking`), creating potential lock-order divergence against `Booking -> Payment -> Refund` used by C02 and R01.
  - PostgreSQL `public."Refund"` had `UNIQUE NOT NULL` on `idempotency_key`, but **no** unique index or constraint on `(original_payment_id, btrim(processor_or_receipt_reference))` for `Completed` refunds.
  - For booking-backed adjustment invoices without explicit `RefundLine`s, `invoiceRepository.findFirstByBooking_BookingIdOrderByVersionNoDesc(bookingId)` was called without holding the `Booking` aggregate lock first, exposing concurrent completions to stale `version_no` selection.

## B. Implementation

| File path | Class / Method | Before | After | Reason | Downstream impact |
|---|---|---|---|---|---|
| `CASMS_Backend/src/main/java/com/casms/payment/repository/RefundRepository.java` | `RefundLockScope`, `findLockScope()` | Only `findByIdForUpdate(refundId)` | Added non-locking projection `findLockScope(refundId)` resolving `(refundId, originalPaymentId, bookingId)` before acquiring locks | Prevents lock-order inversion (`Refund` before `Booking`/`Payment`) | Read-only query; preserves all existing repository methods |
| `CASMS_Backend/src/main/java/com/casms/payment/service/RefundService.java` | `lockRefundAggregate()`, `createRefund()`, `approveRefund()`, `completeRefund()`, `rejectRefund()` | `createRefund` locked `Payment`; `approve`/`reject`/`complete` locked only `Refund`; no 255-char length guard; no self-excluding balance recheck on completion | Enforces C02/R01/R02 lock order (`Booking -> Payment -> Refund -> Invoice`); validates `trim()` + max length `255` (`REFUND_REFERENCE_TOO_LONG`); rechecks monetary reservation excluding self under lock; enforces trimmed duplicate-reference check (`REFUND_DUPLICATE_REFERENCE`) | Eliminates duplicate payout-reference race, invoice version race, and over-reservation | Preserves onboard refunds (`bookingId == null` -> `Payment -> Refund`), all `RefundStatus` semantics, and R01 recovery |
| `CASMS_Backend/src/main/java/com/casms/common/exception/GlobalExceptionHandler.java` | `handleDataIntegrityViolation()` | Did not map `uq_refund_completed_payment_reference` | Maps specifically named constraint `uq_refund_completed_payment_reference` to HTTP `409 Conflict` + `REFUND_DUPLICATE_REFERENCE` | Safe post-rollback DB-constraint error mapping without catching generic integrity violations | No SQL issued in aborted transaction |
| `CASMS_Backend/src/main/resources/db/migration/V18__refund_completed_reference_uniqueness.sql` | Fresh Flyway migration `V18` | No DB-level payout-reference uniqueness | Historical duplicate pre-check `DO $$` (fails with exact diagnostics, zero destructive cleanup) + partial unique index `uq_refund_completed_payment_reference` on `(original_payment_id, btrim(processor_or_receipt_reference)) WHERE status = 'Completed' AND ...` | Defense-in-depth DB uniqueness within approved scope | Fresh install verified on PostgreSQL 16.16 |
| `CASMS_Backend/src/main/resources/db/legacy-migration/V168__refund_completed_reference_uniqueness.sql` | Legacy Flyway migration `V168` | No DB-level payout-reference uniqueness | Identical pre-check + partial unique index for legacy track | Parity between fresh and legacy tracks | Upgrade verified on cloned legacy DB (`success = t`) |
| `CASMS_Backend/src/test/resources/flyway/migration-checksums.properties` | Checksum lock entries | Missing `V18` / `V168` | Appended `V18` & `V168` checksums (`306620929`) | Keeps `MigrationChecksumLockTest` green | 3/3 checksum tests pass |
| `CASMS_Backend/src/test/java/com/casms/payment/service/RefundConcurrencyPostgresTest.java` | New PostgreSQL 16 concurrency test suite | None | 10 test methods covering `R02-T01..T22` including 10x repetitions of `R02-T03`, `R02-T12`, `R02-T14` | Real multi-threaded PostgreSQL 16 verification | Opt-in via `CASMS_TEST_POSTGRES_URL` |
| `CASMS_Frontend/CASMS_WebAdmin/src/features/booking/components/RefundWorkspace.tsx` | `ManualRefundAction` | Generic 409 error text; no client max-length guard | Displays exact actionable Vietnamese microcopy on `REFUND_DUPLICATE_REFERENCE`, refreshes authoritative readback, and validates 255-char max length | Prevents Finance from inventing alternate references and refreshes persisted state | `CASMS_WebAdmin` build passes (`tsc -b && vite build`); WebBooking untouched |

## C. Transaction Lock Matrix

| Operation | Aggregate | Lock order | Transaction propagation | Replay behavior |
|---|---|---|---|---|
| `RefundService.createRefund` | Booking (if present) / Payment | `Booking -> Payment -> InvoiceLine (asc ID)` | `REQUIRED` | Same `idempotencyKey` + same intent returns existing `Refund`; incompatible intent throws `409 REFUND_IDEMPOTENCY_CONFLICT` |
| `RefundService.createRefundIsolated` | Booking (if present) / Payment | `Booking -> Payment -> InvoiceLine (asc ID)` | `REQUIRES_NEW` | Same as `createRefund` |
| `RefundService.approveRefund` | Booking (if present) / Payment / Refund | `Booking -> Payment -> Refund` | `REQUIRED` | Same `approvedByUser` + same `approvedAmount` returns existing `Approved`; different actor/amount throws `409 REFUND_APPROVAL_CONFLICT` |
| `RefundService.rejectRefund` | Booking (if present) / Payment / Refund | `Booking -> Payment -> Refund` | `REQUIRED` | Same actor + same normalized reason returns existing `Rejected`; `Completed` throws `400 INVALID_REFUND_STATUS` |
| `RefundService.completeRefund` | Booking (if present) / Payment / Refund / Invoice | `Booking -> Payment -> Refund -> Invoice` | `REQUIRED` | Same `refundId` + same trimmed reference returns existing `Completed`; different reference throws `409 REFUND_COMPLETION_CONFLICT`; different `refundId` on same `originalPayment` + same trimmed reference throws `409 REFUND_DUPLICATE_REFERENCE` |
| `HoldExpiryRefundRecoveryService` (R01) | Booking / Payment / Refund | `Booking -> Payment -> Refund` | `REQUIRES_NEW` per payment (`TransactionTemplate`) | Compatible existing `HOLD_EXPIRED:{bookingId}:{paymentId}` returns `EXISTING_VALID_HANDOFF` (never reopens `Rejected`) |
| `InvoiceService.generateAdjustmentInvoice` | Invoice (serialized by caller's `Booking` lock) | `Booking` (caller) `-> Invoice` (`findByIdForUpdate`) | `REQUIRED` | Rejects `Superseded` or `Voided` invoice with `400 INVOICE_NOT_ADJUSTABLE` |

## D. Migration Report

- **Migration files**:
  - Fresh track: `src/main/resources/db/migration/V18__refund_completed_reference_uniqueness.sql`
  - Legacy track: `src/main/resources/db/legacy-migration/V168__refund_completed_reference_uniqueness.sql`
- **Constraint / Index**: Partial unique index `uq_refund_completed_payment_reference` on `public."Refund" (original_payment_id, btrim(processor_or_receipt_reference)) WHERE status = 'Completed' AND processor_or_receipt_reference IS NOT NULL AND btrim(processor_or_receipt_reference) <> ''`.
- **Uniqueness scope**: Strictly same `original_payment_id` + trimmed `processor_or_receipt_reference` among `Completed` refunds (does NOT impose global uniqueness across different payments/bookings/currencies/providers).
- **Historical duplicate check (`R02-T20`)**: Verified against a 2-row duplicate fixture (`DUP-HIST-001` & `'  DUP-HIST-001 '`): outputs `payment=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1 ref=DUP-HIST-001 refunds=[aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1,aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2] total_approved=1500000.0000` and preserves both rows untouched (`preserved_rows = 2`).
- **Fresh DB result**: Applied cleanly on PostgreSQL 16.16 (`casms-pg-r02-it`); index verified via `pg_indexes`.
- **Upgrade result**: Applied cleanly on cloned legacy DB (`casms-pg-r02-e2e`); `flyway_schema_history` row `version = 168, success = t`, index verified via `pg_indexes`.
- **R00 / Checksum regression**: `MigrationChecksumLockTest` (3/3 PASS), `PortHttpContractTest` (4/4 PASS).

## E. Regression & Acceptance Evidence

| Test ID | Expected | Actual | Status | Evidence |
|---|---|---|---|---|
| **R02-T01** | Same refund, same ref concurrently -> compatible replay, 1 adjustment invoice | 2/2 returned `Completed`, 2 total invoices (V1 Superseded, V2 Issued) | **PASS** | `RefundConcurrencyPostgresTest.t01_t02_*` |
| **R02-T02** | Same refund, different refs concurrently -> 1 `Completed`, 1 `REFUND_COMPLETION_CONFLICT` | `ok=1`, `conflict=1` (`REFUND_COMPLETION_CONFLICT`) | **PASS** | `RefundConcurrencyPostgresTest.t01_t02_*` |
| **R02-T03** (10x) | Different refunds, same payment, same ref concurrently -> 1 `Completed`, 1 `REFUND_DUPLICATE_REFERENCE` | 10/10 repetitions passed (5 with invoice, 5 without invoice) | **PASS** | `RefundConcurrencyPostgresTest.t03_t04_*` (10x) |
| **R02-T04** | Duplicate ref without invoice -> protected independently of invoice lock | 5/5 no-invoice repetitions rejected duplicate with `REFUND_DUPLICATE_REFERENCE` | **PASS** | `RefundConcurrencyPostgresTest.t03_t04_*` |
| **R02-T05** | Different refunds, distinct refs on same payment -> both complete | Both `Completed` | **PASS** | `RefundConcurrencyPostgresTest.t05_t06_*` |
| **R02-T06** | Different payments, same ref -> allowed per approved scope | Both `Completed` | **PASS** | `RefundConcurrencyPostgresTest.t05_t06_*` |
| **R02-T07** | Whitespace normalization (`  ref  ` vs `\tref `) -> detected as duplicate | Rejected with `REFUND_DUPLICATE_REFERENCE` | **PASS** | `RefundConcurrencyPostgresTest.t07_t08_*` |
| **R02-T08** | Blank, 255-char, 256-char refs -> validated without silent truncation | Blank -> `REFUND_REFERENCE_REQUIRED`; 256 -> `REFUND_REFERENCE_TOO_LONG`; 255 -> `Completed` | **PASS** | `RefundConcurrencyPostgresTest.t07_t08_*` |
| **R02-T09** | Approval vs approval (different actors/amounts) -> 1 authoritative approval | `ok=1`, `conflict=1` (`REFUND_APPROVAL_CONFLICT`) | **PASS** | `RefundConcurrencyPostgresTest.t09_t10_t11_*` |
| **R02-T10** | Approval vs rejection -> valid serialized outcome | Cleanly `Approved` or `Rejected` | **PASS** | `RefundConcurrencyPostgresTest.t09_t10_t11_*` |
| **R02-T11** | Completion vs rejection -> `Completed` cannot be overwritten by `Rejected` | Late reject threw `INVALID_REFUND_STATUS` | **PASS** | `RefundConcurrencyPostgresTest.t09_t10_t11_*` |
| **R02-T12** (10x) | Manual refund vs R01 expiry recovery concurrently -> no over-reservation/deadlock | 10/10 repetitions reserved exact `3,000,000 VND`, 0 deadlocks | **PASS** | `RefundConcurrencyPostgresTest.t12_*` (10x) |
| **R02-T13** | New reservation vs completion -> no over-refund | Over-capacity request rejected with `REFUND_EXCEEDS_PAYMENT` | **PASS** | `RefundConcurrencyPostgresTest.t13_t18_t19_*` |
| **R02-T14** (10x) | Concurrent adjustment invoices -> valid `V1->V2->V3` cumulative chain | 10/10 repetitions produced `V1 (Superseded), V2 (Superseded), V3 (Issued, 2,500,000)` | **PASS** | `RefundConcurrencyPostgresTest.t14_t15_*` (10x) |
| **R02-T15** | Sequential adjustment invoices -> cumulative totals preserved | Verified in `t14_t15` + Live Journey B (`14,100,000 -> 13,100,000 -> 12,600,000`) | **PASS** | `RefundConcurrencyPostgresTest` + Journey B |
| **R02-T16** | Stale `Superseded` invoice on explicit `RefundLine` -> rejected without remapping | Threw `INVOICE_NOT_ADJUSTABLE`; refund stayed `Approved` | **PASS** | `RefundConcurrencyPostgresTest.t16_t17_*` |
| **R02-T17** | Invoice failure during completion -> atomic rollback | Refund stayed `Approved`, `completedAt=null`, 1 invoice unchanged | **PASS** | `RefundConcurrencyPostgresTest.t16_t17_*` |
| **R02-T18** | Lost response after commit -> idempotent replay / UI recovery | Verified in `t13_t18_t19` + Live Journey C (`backendCommittedStatus=200`, UI recovered) | **PASS** | `RefundConcurrencyPostgresTest` + Journey C |
| **R02-T19** | Unresolved `Failed` refund still reserves capacity | `remainingRefundableAmount == 0` | **PASS** | `RefundConcurrencyPostgresTest.t13_t18_t19_*` |
| **R02-T20** | Historical duplicate detection without destructive cleanup | Blocker diagnostic emitted with exact IDs & amount; `preserved_rows = 2` | **PASS** | PostgreSQL `tmp_refund` check + `pg_indexes` |
| **R02-T21** | Authorization: Passenger & Booking Agent rejected | Both returned HTTP `403 Forbidden`; refund remained `Approved` | **PASS** | `RefundConcurrencyPostgresTest.t20_t21_t22_*` |
| **R02-T22** | Unrelated bookings complete concurrently without global serialization | Both completed concurrently | **PASS** | `RefundConcurrencyPostgresTest.t20_t21_t22_*` |
| **R02-T23** | Full R01 regression (`HoldExpiryRefundRecoveryPostgresTest`, `PaymentSchedulerTest`, `RefundServiceTest`) | 11/11 + 4/4 + 5/5 PASS (total Maven suite 37/37 PASS) | **PASS** | Maven Surefire `Tests run: 37, Failures: 0, Errors: 0` |

### Live Browser Acceptance Financial Evidence (Journeys A–D)

| Journey | Booking / Payment | Settled (VND) | Refund IDs & Final States | Invoices (Version Chain) | Completed Refund Total | Verified Net Paid | Outcome |
|---|---|---|---|---|---|---|---|
| **A (Duplicate race, 2 contexts)** | `5e29d256-7311-4608-8f41-3221f79f9d62` (`BK-0017`) / `12dc4b8a-5297-4157-92c5-45eba2367135` | `4,230,000` | `0d305e89-...`: `1,000,000` `Completed` (`SYNTH-JA-DUP-001`); `aa863f40-...`: `500,000` `Approved` (`null`) | `V1` Superseded (`14,100,000`) -> `V2` Issued (`13,100,000`) | `1,000,000` | `3,230,000` | 1 succeeded (`200`), 1 rejected (`409 REFUND_DUPLICATE_REFERENCE`), UI copy verified |
| **B (Separate refunds + WebBooking)** | `93d0f3c9-0cda-41ae-a587-71ad8ee6c010` (`BK-0018`) / `3ec1a582-ea56-458a-80a8-f3d9f1371216` | `4,230,000` | `23587522-...`: `1,000,000` `Completed` (`SYNTH-JB-001`); `59b0013a-...`: `500,000` `Completed` (`SYNTH-JB-002`) | `V1` Superseded (`14,100,000`) -> `V2` Superseded (`13,100,000`) -> `V3` Issued (`12,600,000`) | `1,500,000` | `2,730,000` | Both `Completed`, remaining capacity `2,730,000`, WebBooking shows `2.730.000` |
| **C (Post-commit lost response)** | `b461c3ae-8db9-4fe1-ac29-420ceba43577` (`BK-0019`) / `375d4d75-f979-4780-886e-ee5d8e7558c8` | `4,230,000` | `470175c3-...`: `1,000,000` `Completed` (`SYNTH-JC-LOST-001`) | `V1` Superseded (`14,100,000`) -> `V2` Issued (`13,100,000`) | `1,000,000` | `3,230,000` | Backend committed (`200`), response aborted, UI entered recovery & reconciled cleanly |
| **D (R01 handoff + R02 completion)** | `7784cb21-70f2-4f0e-bf0f-979490721081` (`BK-0020`, `Cancelled` / `HOLD_EXPIRED`) / `f5bc6597-b41d-413e-bf42-c826f500dd93` | `4,230,000` | `8e9522ff-...`: `4,230,000` `Completed` (`SYNTH-JD-R01-001`) | None (no booking invoice issued) | `4,230,000` | `0` | R01 recovery created `Refund.Requested`, Finance approved & completed via WebAdmin |

## F. Final Acceptance

- **Implementation status**: **COMPLETE**
- **Acceptance status**: **PASS** (all PostgreSQL 16 concurrency & regression tests `R02-T01..T23` including 10x repetitions of `R02-T03`/`T12`/`T14`, fresh `V18` & upgrade `V168` migrations, `CASMS_WebAdmin` build, and all 4 live Chromium browser acceptance journeys A–D passed with persisted PostgreSQL and browser evidence; R00 & R01 changes preserved; zero MobileApp/applied-migration/production-DB modifications; no commit/push performed).
