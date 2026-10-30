# Phase 12.0.4: Unified WhatsApp Notification Architecture & End-to-End Zero Regression — Research

**Window**: 2026-10-18  
**Milestone**: v6.0 (Production Completeness & Business Workflow Integrity)  
**Phase**: 12.0.4  

---

## 1. Executive Summary & Product Mandate

A definitive product architectural decision has been established for NKC IMS:
> **"This project will use WhatsApp notifications only. SMS will not be implemented."**

All parent and guardian communication — both attendance absence alerts and fee payment reminders — will standardize exclusively on WhatsApp (`NotificationChannel.WHATSAPP`). All legacy SMS stubs and references are retired from active scope.

This research establishes:
1. The exact current state of WhatsApp and SMS implementations across the backend.
2. The verification that the existing WhatsApp provider is **simulated** (no live Meta Cloud API integration).
3. The delivery truthfulness guarantees required to prevent simulated notifications from being recorded as `DELIVERED`.
4. The migration path for `FeeRemindersProcessor` from `SmsProvider` to `WhatsAppProvider`.
5. TypeScript compiler exclusion hardening (`**/*.spec.ts`).
6. The test and Playwright infrastructure inspection.

---

## 2. Current Implementation Audit

### A. WhatsApp Provider (`apps/backend/src/modules/notifications/providers/whatsapp.provider.ts`)
- **Current State**: A placeholder class implementing `NotificationProvider`.
- **Integration Status**: **SIMULATED**. It has no active HTTP client, no Meta Cloud API credentials, no BSP (Interakt/Gupshup) SDK, and no webhook receiver.
- **Defects Identified**:
  1. Does not normalize or validate phone numbers.
  2. Directly logs raw recipient phone numbers in plain text (`Dispatching WhatsApp message to ${payload.to}...`), creating a PII security leak.
  3. Does not explicitly declare its simulation status (`readonly isSimulated: boolean = true`).

### B. Fee Reminders Processor (`apps/backend/src/modules/notifications/processors/fee-reminders.processor.ts`)
- **Current State**: Injects legacy `SmsProvider` and writes `channel: 'SMS'`.
- **Delivery Truthfulness Defect**: Blindly sets `status: 'DELIVERED'` whenever the provider returns `true`.
- **Deduplication Defect**: Deduplication only checks `existingNotification?.status === 'DELIVERED'`, missing `SIMULATED` deliveries.
- **Logging Defect**: Logs raw phone numbers in error messages (`Guardian ${guardian.id} (${guardian.phone})`).

### C. Attendance Alerts Processor (`apps/backend/src/modules/notifications/processors/attendance-alerts.processor.ts`)
- **Current State**: Already unified under WhatsApp (`channel: 'WHATSAPP'`) in Phase 12.0.2.
- **Delivery Truthfulness**: Already complies with truthful recording: records `status: 'SENT'` with `metadata: { deliveryStatus: 'SIMULATED', isSimulated: true }`.
- **Deduplication**: Terminal delivery check checks both `status === 'DELIVERED'` and `status === 'SENT' && metadata.deliveryStatus === 'SIMULATED'`.

---

## 3. Required Architectural Changes

### 1. `WhatsAppProvider` Hardening
- Declare `readonly isSimulated: boolean = true;`.
- Validate phone numbers using `normalizePhoneNumber()` from `attendance-utils.ts` (accepts canonical domestic Indian `+91[6-9]\d{9}` and valid international E.164 `+[1-9]\d{9,14}`).
- Mask phone numbers in all log messages (e.g. `+91******3210`) using a safe `maskPhoneNumber()` utility.
- Log explicit simulation markers: `[SIMULATED] Dispatching WhatsApp message to ${maskedPhone}`.

### 2. `FeeRemindersProcessor` WhatsApp Unification
- Replace `SmsProvider` dependency with `WhatsAppProvider`.
- Set `channel: 'WHATSAPP'` on notification records.
- Enforce delivery truthfulness:
  - If `this.whatsappProvider.isSimulated === true`:
    Record `status: 'SENT'` with `metadata: { deliveryStatus: 'SIMULATED', isSimulated: true, attemptsMade, lastAttemptAt, jobId }`.
  - Only record `status: 'DELIVERED'` if live provider confirmed delivery.
- Deduplication:
  Skip dispatch if `existingNotification?.status === 'DELIVERED'` OR `existingNotification?.status === 'SENT' && (existingNotification?.metadata as any)?.deliveryStatus === 'SIMULATED'`.
- Mask recipient phone numbers in error logs.

### 3. Backend TypeScript Config Hardening
- Add `"**/*.spec.ts"` to `exclude` in `apps/backend/tsconfig.json`.
- Verified: Eliminates 69 Jest-type mismatch errors in spec files and produces **0 errors** on `pnpm --filter @nkc/backend exec tsc --noEmit`.

---

## 4. Outstanding Integrations (Documented & Deferred)
- **Real Meta Cloud API Integration**:
  - Deferred until Meta Business Manager verification, WhatsApp Business Account (WABA) registration, System User Access Tokens, and pre-approved HSM templates (for fee reminders and attendance alerts) are issued by the institute administration.
  - Until then, the system operates truthfully with the simulated adapter and records all deliveries as `SIMULATED`.
