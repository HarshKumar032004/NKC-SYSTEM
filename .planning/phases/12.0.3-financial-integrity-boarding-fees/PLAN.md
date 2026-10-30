# Phase 12.0.3 Execution Plan: Financial Integrity, Boarding Fees & Report-Card PDF Scoping

**Phase**: `12.0.3`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements Addressed**: `FEE-01`, `FEE-02`, `REP-01`, `REP-02`  
**Dependencies**: Phase 12.0.1 (query scoping foundation)  
**Status**: Ready for Review  
**Date**: 2026-10-18  

---

## 1. Architectural Invariants & System Boundaries

### A. Non-Negotiable Financial Rules (`FEE-01`, `FEE-02`)
1. **Integer Currency Invariant (paise/cents)**:
   - All amounts in `fee_installments.amount_due`, `fee_installments.amount_paid`, and `fee_structures.total_amount` must be stored as integers representing paise. ₹500 = `50000`.
   - `branch.hostelFee` and `branch.messFee` are stored as `Decimal(10, 2)` representing **Rupees**.
   - **Explicit Conversion Rule**:
     $$\text{hostelFeePaise} = \text{Math.round}(\text{Number}(\text{branch.hostelFee}) \times 100)$$
     $$\text{messFeePaise} = \text{Math.round}(\text{Number}(\text{branch.messFee}) \times 100)$$
     Never multiply or divide twice. If either fee is $\le 0$, no installment is generated for that component.
2. **Ledger Immutability & Append-Only Record Integrity**:
   - Posted financial records (`FeeInstallment`, `PaymentTransaction`, `Receipt`) are immutable.
   - An update to a student profile (e.g. changing phone, address, or unchecking `isHosteler`) must **never** delete, move, or zero-out already created fee installments.
   - Batch transfers between batches within a branch must **never** delete, recalculate, or regenerate existing installments.
3. **Installment Identity & Duplicate Prevention**:
   - Because `FeeInstallment` requires a `feeStructureId` foreign key and does not have a composite unique constraint (since tuition split plans produce multiple installments for the same structure), duplicate prevention is enforced via:
     1. PostgreSQL transaction-scoped advisory locks on the student:
        `SELECT pg_advisory_xact_lock(hashtext(${branchId}), hashtext(${'boarding_fees:' + studentId}))`
     2. Pre-creation re-evaluation under lock:
        Checking whether `FeeInstallment` records for the branch's `"Hostel Fee"` or `"Mess Fee"` structure already exist for that `studentId`.
     3. Idempotent skipping: If an installment already exists, generation is skipped.

### B. Report-Card PDF Scoping & Error Sanitization (`REP-01`, `REP-02`)
1. **Branch Scoping & Soft-Delete Model Separation**:
   - `student.findFirst` must filter `{ id: studentId, branchId, deletedAt: null }`.
   - `exam.findFirst` must filter `{ id: examId, branchId }` (Exam has no `deletedAt` column).
   - If either is not found, throw typed `NotFoundException`.
2. **Storage Reliability & Information Disclosure Prevention**:
   - PDF document stream errors must be trapped via `doc.on('error', ...)` and mapped to `InternalServerErrorException`.
   - Storage upload (`PutObjectCommand`) failures must be caught, logged internally, and mapped to `ServiceUnavailableException('Object storage upload failed. Report card generation is temporarily unavailable.')`.
   - Presigned URL signing (`getSignedUrl`) failures must be caught, logged internally, and mapped to `BadGatewayException('Failed to generate secure download link for report card')`.
   - Client responses must strictly return `{ url: string }` on success, or standard sanitized NestJS error payloads on failure. No internal R2 hostnames, account IDs, bucket names, or object paths may be exposed.

---

## 2. Requirement-to-Code Traceability Matrix

| Requirement | Code Location | Target Method / Function | Implementation Mechanism |
|---|---|---|---|
| **FEE-01** | `apps/backend/src/modules/students/students.service.ts` | `create()`, `update()`, `generateBoardingInstallments()` helper | Read `branch.hostelFee` / `messFee`, convert to paise ($\times 100$), resolve/provision branch system `FeeStructure`, generate `FeeInstallment` |
| **FEE-02** | `apps/backend/src/modules/students/students.service.ts` | `update()`, `transferBatch()` | Wrap boarding installment creation in PostgreSQL advisory lock; check existing installments; leave installments completely untouched on batch transfer or day-scholar update |
| **REP-01** | `apps/backend/src/modules/exams/exams.service.ts` | `generateReportCardPdf()` | Scope student query by `{ id, branchId, deletedAt: null }` and exam query by `{ id, branchId }`; return 404 for missing/cross-branch/soft-deleted records |
| **REP-02** | `apps/backend/src/modules/exams/exams.service.ts` | `generateReportCardPdf()` | Add `doc.on('error')`; isolate `PutObjectCommand` (throw `ServiceUnavailableException`); isolate `getSignedUrl` (throw `BadGatewayException`); sanitize errors |

---

## 3. Concise Technical Design

```
+---------------------------------------------------------------------------------------------------+
|                                      STUDENT CREATION / UPDATE                                    |
|                                                                                                   |
|  1. Enter prisma.$transaction                                                                     |
|  2. Acquire pg_advisory_xact_lock(hashtext(branchId), hashtext('boarding_fees:' + studentId))     |
|  3. If isHosteler == true:                                                                        |
|     a. Convert branch.hostelFee & messFee (Rupees -> Paise = round(fee * 100))                    |
|     b. Find or create FeeStructure('Hostel Fee', branchId, hostelFeePaise)                        |
|     c. Find or create FeeStructure('Mess Fee', branchId, messFeePaise)                            |
|     d. For each component (if fee > 0):                                                           |
|        - Check: SELECT id FROM fee_installments WHERE student_id = ? AND fee_structure_id = ?     |
|        - If NOT found:                                                                            |
|            Schedule:                                                                              |
|              - LUMP_SUM: 1 installment, dueDate = today + 15 days                                 |
|              - INSTALLMENT: 2 installments (50% Month 1, 50% Month 4)                             |
|            INSERT into fee_installments                                                           |
|        - If FOUND: SKIP (preserve existing historical installment)                                |
|  4. Commit Transaction (Lock automatically released)                                              |
+---------------------------------------------------------------------------------------------------+

+---------------------------------------------------------------------------------------------------+
|                                      REPORT-CARD PDF GENERATION                                   |
|                                                                                                   |
|  1. student = student.findFirst({ id, branchId, deletedAt: null }) -> 404 if missing              |
|  2. exam = exam.findFirst({ id, branchId }) -> 404 if missing                                     |
|  3. results = examResult.findMany({ examId, studentId })                                          |
|  4. Generate PDF Stream (PDFKit):                                                                 |
|     doc.on('error') -> InternalServerErrorException                                              |
|  5. Upload to Cloudflare R2:                                                                      |
|     try { s3Client.send(PutObjectCommand) }                                                       |
|     catch -> ServiceUnavailableException (503)                                                    |
|  6. Generate Presigned URL:                                                                       |
|     try { getSignedUrl(GetObjectCommand, 3600s) }                                                 |
|     catch -> BadGatewayException (502)                                                            |
|  7. Return { url }                                                                                |
+---------------------------------------------------------------------------------------------------+
```

---

## 4. Affected Files Inventory

| File Path | Nature of Change | Description |
|---|---|---|
| `apps/backend/src/modules/students/students.service.ts` | **MODIFIED** | Add boarding fee calculation, system `FeeStructure` resolution, PostgreSQL advisory locking, and idempotent installment generation in `create` and `update`. Preserve immutability on `transferBatch`. |
| `apps/backend/src/modules/exams/exams.service.ts` | **MODIFIED** | Harden `generateReportCardPdf` with isolated error handling for PDF stream, R2 upload (`ServiceUnavailableException`), and presigned URL generation (`BadGatewayException`). |
| `apps/backend/src/modules/students/students.service.spec.ts` | **MODIFIED** | Add unit tests for boarding fee installment calculation, money-unit conversion, duplicate prevention on updates, batch transfer immutability, and advisory locking. |
| `apps/backend/src/modules/exams/exams.service.spec.ts` | **MODIFIED** | Add unit tests for R2 upload failure, presigned URL signing failure, PDF rendering error handling, and query scoping. |
| `docs/docs.md` | **MODIFIED** | Document hostel and mess fee auto-generation, conversion formulas, installment scheduling, and report-card PDF failure modes. |
| `docs/known-issues.md` | **MODIFIED** | Mark `GAP-003` as `FIXED`. |

---

## 5. Sequenced Implementation Tasks

### Task 1: Boarding Fee Helper & System FeeStructure Resolution (`FEE-01`)
- In `apps/backend/src/modules/students/students.service.ts`:
  - Implement a private helper method `ensureBoardingInstallments(tx: Prisma.TransactionClient, student: Student, branch: Branch, paymentType: PaymentType)`:
    1. Acquire PostgreSQL advisory lock:
       ```typescript
       await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${branch.id}), hashtext(${`boarding_fees:${student.id}`}))`;
       ```
    2. Convert `branch.hostelFee` and `branch.messFee` from `Decimal` (Rupees) to integer paise:
       ```typescript
       const hostelFeePaise = Math.round(Number(branch.hostelFee || 0) * 100);
       const messFeePaise = Math.round(Number(branch.messFee || 0) * 100);
       ```
    3. For each active fee component (`hostelFeePaise > 0`, `messFeePaise > 0`):
       - Find or create system `FeeStructure` named `'Hostel Fee'` / `'Mess Fee'` for `branchId`:
         ```typescript
         let structure = await tx.feeStructure.findFirst({
           where: { branchId: branch.id, name: componentName, isArchived: false },
         });
         if (!structure) {
           structure = await tx.feeStructure.create({
             data: {
               branchId: branch.id,
               name: componentName,
               totalAmount: feePaise,
               isArchived: false,
             },
           });
         }
         ```
       - Check if student already has installments for this structure:
         ```typescript
         const existingInstallments = await tx.feeInstallment.findFirst({
           where: { studentId: student.id, feeStructureId: structure.id },
         });
         ```
       - If none exist, create installments matching `paymentType`:
         - `LUMP_SUM`: 1 installment, `amountDue: feePaise`, `dueDate: today + 15 days`.
         - `INSTALLMENT`: 2 installments:
           - Installment 1: `amountDue: Math.floor(feePaise / 2)`, `dueDate: today + 1 month`.
           - Installment 2: `amountDue: feePaise - Math.floor(feePaise / 2)`, `dueDate: today + 4 months`.

### Task 2: Student Creation & Update Integration (`FEE-01`, `FEE-02`)
- In `StudentsService.create`:
  - Call `ensureBoardingInstallments` if `dto.isHosteler === true`.
- In `StudentsService.update`:
  - If `dto.isHosteler === true` and student was previously `isHosteler: false`, fetch branch and invoke `ensureBoardingInstallments`.
  - If `dto.isHosteler === false`, do NOT delete or modify existing installments (ledger immutability).
- In `StudentsService.transferBatch`:
  - Verify that no installments are modified, recalculated, or deleted.

### Task 3: Harden `generateReportCardPdf` Storage & Scoping (`REP-01`, `REP-02`)
- In `apps/backend/src/modules/exams/exams.service.ts`:
  - In `generateReportCardPdf`:
    - Keep `student.findFirst` with `{ id: studentId, branchId, deletedAt: null }` -> throws `NotFoundException('Student not found in this branch')`.
    - Keep `exam.findFirst` with `{ id: examId, branchId }` -> throws `NotFoundException('Exam not found in this branch')`.
    - Add `doc.on('error', (err) => reject(new InternalServerErrorException('Failed to generate report card document')))`
    - Isolate R2 upload in a dedicated try/catch:
      ```typescript
      try {
        await this.s3Client.send(new PutObjectCommand({
          Bucket: this.configService.get('R2_BUCKET_NAME') || 'nkc-ims-vault',
          Key: fileKey,
          Body: pdfData,
          ContentType: 'application/pdf',
        }));
      } catch (uploadErr: any) {
        this.logger.error(`Failed to upload report card to R2: ${uploadErr?.message}`, uploadErr?.stack);
        throw new ServiceUnavailableException('Object storage upload failed. Report card generation is temporarily unavailable.');
      }
      ```
    - Isolate presigned URL generation in a dedicated try/catch:
      ```typescript
      try {
        const url = await getSignedUrl(
          this.s3Client,
          new GetObjectCommand({
            Bucket: this.configService.get('R2_BUCKET_NAME') || 'nkc-ims-vault',
            Key: fileKey,
          }),
          { expiresIn: 3600 }
        );
        return { url };
      } catch (signingErr: any) {
        this.logger.error(`Failed to generate presigned URL for report card: ${signingErr?.message}`, signingErr?.stack);
        throw new BadGatewayException('Failed to generate secure download link for report card');
      }
      ```

### Task 4: Unit Test Suite Expansion
- In `apps/backend/src/modules/students/students.service.spec.ts`:
  - Add focused tests verifying:
    1. Student creation with `isHosteler: true` converts `hostelFee` & `messFee` from Rupees to integer paise ($\times 100$) and creates installments.
    2. Student creation with `isHosteler: false` creates zero boarding installments.
    3. Installments are split into 2 for `INSTALLMENT` and 1 for `LUMP_SUM`.
    4. Student update from day-scholar to hosteler generates boarding installments.
    5. Student update when already hosteler does NOT duplicate installments.
    6. Student update from hosteler to day-scholar does NOT delete existing installments.
    7. Concurrent boarding installment generation under advisory lock skips duplicates.
    8. Batch transfer leaves existing fee installments and transactions completely untouched.
- In `apps/backend/src/modules/exams/exams.service.spec.ts`:
  - Add focused tests verifying:
    1. `generateReportCardPdf` throws `NotFoundException` when student is soft-deleted or belongs to another branch.
    2. `generateReportCardPdf` throws `NotFoundException` when exam belongs to another branch.
    3. `generateReportCardPdf` throws `ServiceUnavailableException` when R2 upload fails.
    4. `generateReportCardPdf` throws `BadGatewayException` when presigned URL generation fails.
    5. `generateReportCardPdf` returns `{ url: string }` on successful generation and upload.

### Task 5: Documentation Updates
- Update `docs/docs.md`:
  - Document boarding fee calculation formulas, money unit conversions, and installment scheduling.
  - Document report-card PDF storage failure modes and HTTP status codes (503 for upload failure, 502 for signing failure).
- Update `docs/known-issues.md`:
  - Mark `GAP-003` as `FIXED`.

---

## 6. Unit & Integration Test Cases

### `StudentsService` Tests (Target: 8 New Tests)
1. `creation: isHosteler true creates integer-paise hostel & mess installments`
2. `creation: isHosteler false creates zero boarding installments`
3. `scheduling: LUMP_SUM creates 1 installment (15 days), INSTALLMENT creates 2 installments (1 mo, 4 mos)`
4. `money units: branch Decimal 50000.00 converts to 5000000 paise (not 50000)`
5. `idempotency: update of existing hosteler student preserves installments without duplication`
6. `transition: update from day-scholar to hosteler generates boarding installments`
7. `immutability: update from hosteler to day-scholar does not delete existing installments`
8. `batch transfer: transferBatch leaves existing fee installments and transactions untouched`

### `ExamsService` Tests (Target: 4 New/Updated Tests)
1. `scoping: throws NotFoundException when student is soft-deleted or cross-branch`
2. `scoping: throws NotFoundException when exam belongs to another branch`
3. `storage: throws ServiceUnavailableException when PutObjectCommand rejects`
4. `presigning: throws BadGatewayException when getSignedUrl rejects`

---

## 7. Verification Plan & Quality Gates

1. **Unit Test Verification**:
   - Run focused `students.service.spec.ts` and `exams.service.spec.ts`.
   - Run complete backend test suite: `pnpm --filter @nkc/backend test`.
   - Verify all 157 existing tests continue to pass + all new tests pass.
2. **Type Check & Compilation**:
   - Backend build: `pnpm --filter @nkc/backend build` (must exit with code 0).
   - Frontend typecheck: `pnpm --filter frontend exec tsc -p tsconfig.json --noEmit` (must exit with code 0).
3. **No Migration / Database Drift**:
   - Verify `git status` shows zero changes to `prisma/schema.prisma` or `prisma/migrations`.

---

## 8. Explicit Non-Goals & Safety Constraints

- **No Schema Changes / Migrations**: All features must execute against the current Prisma schema and PostgreSQL database without DDL changes or migrations.
- **No Tuition Concession on Boarding Fees**: Academic scholarships (`discountPercent`) apply to tuition structures, not boarding amenities.
- **No Retroactive Invoicing for Existing Students**: Existing students enrolled before Phase 12.0.3 are not modified.
- **No Deletion of Financial Records**: Fee installments and payment transactions are strictly immutable.
- **No Leaking of Secrets**: Storage exceptions must never expose internal S3 endpoints, credentials, or private bucket names.

---

## 9. Blockers & Decisions for Human Approval

Before proceeding to implementation, please confirm the following design decisions:

1. **Money Unit Conversion Confirmation**:
   - `Branch.hostelFee` (e.g. `50000.00`) and `Branch.messFee` (e.g. `30000.00`) are stored in **Rupees** in the database and frontend UI.
   - We will convert them to integer paise via $\times 100$ (`5000000` paise = ₹50,000.00) when populating `FeeInstallment.amountDue`.
   - *Confirmation requested*: Please confirm this conversion rule.
2. **Tuition Discount Exclusion**:
   - We plan to NOT apply `discountPercent` (tuition scholarship) to hostel and mess fees, as boarding fees are fixed facility charges.
   - *Confirmation requested*: Please confirm that `discountPercent` should apply only to tuition fee structures.
3. **Installment Schedule for Boarding Fees**:
   - Boarding fees will follow the student's `paymentType`:
     - `LUMP_SUM`: 1 installment due in 15 days.
     - `INSTALLMENT`: 2 installments (50% in 1 month, 50% in 4 months), matching the tuition schedule.
   - *Confirmation requested*: Please confirm this installment cadence.
