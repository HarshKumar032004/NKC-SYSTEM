# Phase 12.0.4: Unified WhatsApp Notification Architecture & End-to-End Zero Regression — Plan

**Execution Window**: 2026-10-18  
**Milestone**: v6.0 (Production Completeness & Business Workflow Integrity)  
**Phase**: 12.0.4 (Final Milestone Convergence Phase)  
**Status**: COMPLETED (2026-10-19)  

---

## 1. Objectives & Requirements

### Primary Objectives
1. **WhatsApp Sole Messaging Channel**: Retract and remove all SMS scope. Standardize on WhatsApp (`NotificationChannel.WHATSAPP`) for all parent/guardian alerts (fee reminders and attendance).
2. **Delivery Truthfulness**: Clearly distinguish simulated notifications from real WhatsApp API delivery. Record `status: 'SENT'` with `metadata: { deliveryStatus: 'SIMULATED', isSimulated: true }`. Never claim real telecom delivery until supported by confirmed real provider status.
3. **Outstanding Status**: Document real Meta Cloud API integration as outstanding/deferred.
4. **TypeScript Hardening**: Exclude `**/*.spec.ts` from backend `tsconfig.json` so production `tsc --noEmit` passes with 0 errors.
5. **Quality Gate Verification**: Run full regression quality gate across backend unit tests, frontend TypeScript compilation, and Playwright E2E suites.

### Requirements Mapped
- [x] **WA-01**: Standardize on WhatsApp as the sole notification channel for attendance alerts and fee reminders (`NotificationChannel.WHATSAPP`). Enforce canonical E.164 / Indian 10-digit phone normalization and recipient phone masking (`+91******3210`) in logs.
- [x] **WA-02**: Enforce delivery truthfulness in `WhatsAppProvider` and `FeeRemindersProcessor`. Simulated notifications must never be recorded as `DELIVERED`. When simulated, record `status: 'SENT'` with `metadata: { deliveryStatus: 'SIMULATED', isSimulated: true }`. Real WhatsApp Cloud API delivery remains documented as outstanding/deferred.
- [x] **REG-01**: Retain 100% green pass rate across the full backend test baseline (17 suites / 181 tests) including unit tests for WhatsApp unification, phone normalization, phone masking, and simulated delivery truthfulness.
- [x] **REG-02**: Retain 0 TypeScript compilation errors across frontend (`tsc -p tsconfig.json --noEmit`) and add `**/*.spec.ts` exclusion to backend `tsconfig.json` so backend `tsc --noEmit` passes cleanly with 0 compilation errors.
- [x] **REG-03**: Retain 100% green pass rate across Playwright test suite (19/19 passed), verifying attendance alerts, roles global route loading, and student boarding fee calculation.

---

## 2. Implementation Waves

### Wave 1: WhatsApp Provider & Masking Hardening
- Update `apps/backend/src/modules/notifications/providers/whatsapp.provider.ts`:
  - Declare `readonly isSimulated: boolean = true;`.
  - Validate and canonicalize recipient phone with `normalizePhoneNumber()`.
  - Mask recipient phone numbers in logs (`maskPhoneNumber()`).
  - Add explicit `[SIMULATED]` logging.

### Wave 2: FeeRemindersProcessor WhatsApp Unification & Delivery Truthfulness
- Update `apps/backend/src/modules/notifications/processors/fee-reminders.processor.ts`:
  - Replace `SmsProvider` with `WhatsAppProvider`.
  - Set `channel: 'WHATSAPP'`.
  - Set `status: 'SENT'` with `metadata.deliveryStatus = 'SIMULATED'` when `isSimulated === true`.
  - Update deduplication check to recognize both `DELIVERED` and `SIMULATED` terminal deliveries.
  - Mask phone numbers in error logs.
- Update `apps/backend/src/modules/notifications/notifications.module.ts`:
  - Wire `WhatsAppProvider` into `FeeRemindersProcessor`.

### Wave 3: Unit Testing & Full Test Suite Execution
- Update `apps/backend/src/modules/notifications/processors/fee-reminders.processor.spec.ts`:
  - Test WhatsApp channel assignment.
  - Test truthful `SIMULATED` delivery recording when provider is simulated.
  - Test truthful `DELIVERED` delivery recording when provider is live.
  - Test deduplication against existing `SIMULATED` records.
  - Test phone number normalization and invalid format handling.
- Run `pnpm --filter @nkc/backend test`: All suites must pass 100% green.

### Wave 4: Frontend Type Checking & Playwright E2E Verification
- Verify `pnpm --filter @nkc/frontend exec tsc -p tsconfig.json --noEmit` (0 errors).
- Verify `pnpm --filter @nkc/backend exec tsc --noEmit` (0 errors).
- Add E2E tests for v6.0 milestone features (roles global route, attendance reconciliation, boarding fees).
- Verify Playwright execution.
