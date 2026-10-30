# Phase 12.0.3 Research: Financial Integrity, Boarding Fees & Report-Card PDF Scoping

**Phase**: `12.0.3`  
**Milestone**: `v6.0 (Production Completeness & Business Workflow Integrity)`  
**Requirements**: `FEE-01`, `FEE-02`, `REP-01`, `REP-02`  
**Status**: Completed Research  
**Date**: 2026-10-18  

---

## 1. Deep Domain & Codebase Analysis

### A. Student Boarding Fees & Financial Models (`FEE-01`, `FEE-02`, `GAP-003`)

#### 1. Current State in Codebase
- **Hostel & Mess Fields on Branch**:
  - In `apps/backend/prisma/schema.prisma` (L189–190):
    ```prisma
    model Branch {
      ...
      hostelFee Decimal @default(0) @map("hostel_fee") @db.Decimal(10, 2)
      messFee   Decimal @default(0) @map("mess_fee")   @db.Decimal(10, 2)
      ...
    }
    ```
  - Documented as `GAP-003` in `docs/known-issues.md`:
    > "Hostel/mess fees are informational only: `branches.hostel_fee` and `branches.mess_fee` are stored on the Branch model but are never automatically included in student installment calculations. They appear to be for display/reference only."
  - Documented in `docs/docs.md` (L598):
    > "All amounts in paise. Branch `hostelFee`/`messFee` are informational only — not automatically included."
- **Student Opt-In in Frontend**:
  - In `apps/frontend/app/(dashboard)/students/new/page.tsx` (L465–484), Step 4 features an explicit checkbox:
    ```tsx
    <Label>Opt-in for Hostel & Mess</Label>
    <p className="text-sm text-muted-foreground">
      Hostel and mess fees will be automatically applied to this student.
    </p>
    ```
  - This checkbox binds to `isHosteler: boolean` in `CreateStudentDto`.
- **Existing Creation Logic in `StudentsService.create`**:
  - In `apps/backend/src/modules/students/students.service.ts` (L91–95):
    ```typescript
    // Fetch branch to get hostelFee and messFee
    const branch = await this.prisma.branch.findUnique({
      where: { id: activeBranchId }
    });
    if (!branch) throw new BadRequestException('Branch not found');
    ```
  - The branch is fetched, but lines 139–180 create installments **only** for `dto.feeStructureIds` (tuition fee structures). `branch.hostelFee` and `branch.messFee` are completely ignored.

#### 2. Money Units & Currency Conversion Trace
- **Non-Negotiable Rule #1 (`docs/brain.md`)**:
  > "All monetary values are stored as integers (paise/cents). ₹500 = `50000`. Never float. Display by dividing by 100. All `salary`, `amount`, `fee`, `price` DB columns are `Int`."
- **Money Representation in Models**:
  - `FeeStructure.totalAmount`: `Int` (`@map("total_amount") // stored in cents/paise`).
  - `FeeInstallment.amountDue`: `Int` (`@map("amount_due") // cents`).
  - `FeeInstallment.amountPaid`: `Int` (`@map("amount_paid") // cents`).
  - `PaymentTransaction.amount`: `Int` (`@map("amount") // cents`).
- **Money Representation on `Branch` (`hostelFee`, `messFee`)**:
  - `Branch.hostelFee`: `Decimal(10, 2)`.
  - `Branch.messFee`: `Decimal(10, 2)`.
  - In `apps/backend/prisma/seed.ts` (L187–188):
    `hostelFee: 50000.00, messFee: 30000.00`
  - In `apps/backend/prisma/e2e-fixtures.ts` (L51–52):
    `hostelFee: 45000, messFee: 28000`
  - In `apps/frontend/app/(dashboard)/branches/page.tsx` (L190):
    `cell: ({ row }: any) => \`₹\${row.original.hostelFee?.toLocaleString() || 0}\``
  - The branch creation inputs in `branches/page.tsx` (L418, L431) take inputs in **Rupees** (`placeholder="50000"`), and the branches table displays them directly as Rupees (`₹50,000`).
  - **Explicit Conversion Rule**:
    To store hostel and mess fees in integer paise inside `FeeInstallment.amountDue`:
    $$\text{hostelFeePaise} = \text{Math.round}(\text{Number}(\text{branch.hostelFee}) \times 100)$$
    $$\text{messFeePaise} = \text{Math.round}(\text{Number}(\text{branch.messFee}) \times 100)$$
    *Example*: ₹50,000.00 becomes `5000000` paise. ₹30,000.00 becomes `3000000` paise.
    *Guard*: If `hostelFeePaise <= 0` or `messFeePaise <= 0`, no installment is generated for that respective component.

#### 3. Foreign Key Architecture: `FeeStructure` and `FeeInstallment`
- In `apps/backend/prisma/schema.prisma` (L657–673):
  ```prisma
  model FeeInstallment {
    id             String            @id @default(uuid()) @db.Uuid
    studentId      String            @map("student_id") @db.Uuid
    feeStructureId String            @map("fee_structure_id") @db.Uuid
    dueDate        DateTime          @map("due_date") @db.Date
    amountDue      Int               @map("amount_due")
    amountPaid     Int               @default(0) @map("amount_paid")
    status         InstallmentStatus @default(PENDING)
    ...
    student        Student           @relation(fields: [studentId], references: [id])
    feeStructure   FeeStructure      @relation(fields: [feeStructureId], references: [id])
  }
  ```
- **Crucial Finding**: `feeStructureId` is a **non-nullable foreign key**. An installment cannot exist without linking to a `FeeStructure`.
- **System FeeStructure Resolution**:
  - Each branch needs a system `FeeStructure` for `"Hostel Fee"` and `"Mess Fee"`.
  - When generating boarding installments, `StudentsService` looks up or auto-provisions these structures per branch:
    - `name: 'Hostel Fee', branchId: activeBranchId, totalAmount: hostelFeePaise`
    - `name: 'Mess Fee', branchId: activeBranchId, totalAmount: messFeePaise`
  - In `apps/frontend/app/(dashboard)/fees/[studentId]/page.tsx` (L58), the student fees view displays `inst.feeStructure.name`. Linking to these structures displays clean labels: `"Hostel Fee"` and `"Mess Fee"`.

#### 4. Installment Identity, Uniqueness & Concurrency Safety
- **Schema Constraints Audit**:
  - `FeeInstallment` has only `@@index([studentId, status])`. There is **no** database-level unique constraint on `(studentId, feeStructureId)`.
  - Why? Because regular tuition installments with `paymentType: 'INSTALLMENT'` create **two** installments with the same `(studentId, feeStructureId)` (split into 50% at Month 1 and 50% at Month 4).
  - Adding `@@unique([studentId, feeStructureId])` to Prisma schema would break standard installment plans.
- **Concurrency & Duplicate Prevention without Schema Changes**:
  - To prevent duplicate installment generation from concurrent requests (e.g. double-click on enrollment or concurrent `PATCH` updates):
    1. Acquire a transaction-scoped PostgreSQL advisory lock:
       `SELECT pg_advisory_xact_lock(hashtext(${activeBranchId}), hashtext(${`boarding_fees:${studentId}`}))`
    2. Under this lock, query:
       ```typescript
       const existingBoardingInstallments = await tx.feeInstallment.findFirst({
         where: {
           studentId,
           feeStructureId: structure.id,
         },
       });
       ```
    3. If an installment for this structure already exists, skip creation.
    4. Any racing concurrent request waits for the advisory lock, then sees the committed installment and safely skips.

#### 5. Lifecycle Invariants: Updates & Transfers (`FEE-02`)
- **Student Creation (`POST /students`)**:
  - If `dto.isHosteler === true`, generate boarding installments under the advisory lock.
- **Student Profile Update (`PATCH /students/:id`)**:
  - In `apps/backend/src/modules/students/students.service.ts` (L347–432):
  - Scenario A: Student already had `isHosteler: true`, and `dto.isHosteler: true` is re-submitted.
    - Result: No new installments generated (prevent duplicate charges).
  - Scenario B: Student transitions from `isHosteler: false` to `isHosteler: true`.
    - Result: Check if boarding installments already exist. If not, generate them.
  - Scenario C: Student transitions from `isHosteler: true` to `isHosteler: false`.
    - Result: Per Non-Negotiable Rule #10 and financial ledger immutability, existing `FeeInstallment` and `PaymentTransaction` records are **never** deleted or mutated. Historical billing records remain intact.
- **Batch Transfer (`POST /students/:id/transfer-batch`)**:
  - In `apps/backend/src/modules/students/students.service.ts` (L435–545):
  - Transfers student between batches within the active branch.
  - Boarding is a branch-level amenity, independent of academic batches.
  - **Invariant**: Batch transfer strictly updates `Enrollment` status (`TRANSFERRED` -> `ACTIVE`). It does **not** generate new installments or touch existing installments.

---

### B. Report-Card PDF Scoping & Cloudflare R2 Hardening (`REP-01`, `REP-02`)

#### 1. Current State of `generateReportCardPdf`
- In `apps/backend/src/modules/exams/exams.service.ts` (L135–205):
  ```typescript
  async generateReportCardPdf(branchId: string, examId: string, studentId: string) {
    const student = await this.prisma.student.findFirst({
      where: { id: studentId, branchId, deletedAt: null }
    });
    const exam = await this.prisma.exam.findFirst({
      where: { id: examId, branchId },
      include: { subjects: true }
    });

    if (!student || !exam) throw new NotFoundException('Data not found');

    const results = await this.prisma.examResult.findMany({
      where: { examId, studentId },
      include: { subject: true }
    });
    ...
  ```
- **Query Scoping Verification (`REP-01`)**:
  - In Phase 12.0.1, the queries were refactored to `findFirst`.
  - `student` lookup filters `{ id: studentId, branchId, deletedAt: null }`.
  - `exam` lookup filters `{ id: examId, branchId }` (Exam has no `deletedAt` column).
  - `results` lookup filters `{ examId, studentId }`. To ensure defense-in-depth, `results` should also assert that the exam belongs to the branch.

#### 2. Storage Failure Analysis (`REP-02`)
- Current PDF rendering and upload logic:
  ```typescript
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50 });
    const buffers: Buffer[] = [];
    doc.on('data', buffers.push.bind(buffers));
    doc.on('end', async () => {
      const pdfData = Buffer.concat(buffers);
      const fileKey = `report-cards/${branchId}/${examId}/${studentId}.pdf`;
      try {
        await this.s3Client.send(new PutObjectCommand({ ... }));
        const url = await getSignedUrl(this.s3Client, new GetObjectCommand({ ... }), { expiresIn: 3600 });
        resolve({ url });
      } catch (err) {
        reject(err);
      }
    });
    ...
  ```
- **Vulnerabilities Identified**:
  1. **Unhandled PDFDocument Errors**: `doc.on('error', ...)` is not registered. Any stream error crashes the process or hangs the Promise.
  2. **Conflated Upload vs Signing Failures**: If `PutObjectCommand` fails, or if `getSignedUrl` fails, `reject(err)` returns the raw AWS exception.
  3. **Information Disclosure Risk**: Raw AWS SDK errors expose private S3 endpoints (e.g. `*.r2.cloudflarestorage.com`), bucket names (`nkc-ims-vault`), and credentials/account IDs in error stack traces.
  4. **Frontend Consumer Expectation**:
     In `apps/frontend/app/(dashboard)/exams/[examId]/results/page.tsx` (L28–35):
     ```typescript
     const handleDownloadReport = async (studentId: string) => {
       try {
         const { data } = await apiClient.get(`/exams/${examId}/report-card/${studentId}`);
         window.open(data.url, '_blank');
       } catch (err: any) {
         toast.error(err.response?.data?.message || 'Failed to generate report card');
       }
     };
     ```
     The frontend expects `{ url: string }` on 200 OK. On error, it displays `err.response?.data?.message`.
- **Hardened Architecture**:
  1. Add `doc.on('error', (err) => reject(new InternalServerErrorException('Failed to generate report card document')))`
  2. Wrap `PutObjectCommand` upload in a dedicated try/catch:
     - Log internal details: `this.logger.error(\`Failed to upload report card to R2: \${err?.message}\`, err?.stack)`
     - Throw `ServiceUnavailableException('Object storage upload failed. Report card generation is temporarily unavailable.')`
  3. Wrap `getSignedUrl` presigning in a dedicated try/catch:
     - Log internal details: `this.logger.error(\`Failed to generate presigned URL for report card: \${err?.message}\`, err?.stack)`
     - Throw `BadGatewayException('Failed to generate secure download link for report card')`

---

## 2. Requirement Traceability Matrix

| Requirement | Description | Target Code / Files | Architectural Mechanism |
|---|---|---|---|
| **FEE-01** | Auto-calculate and generate integer-paise hostel & mess installments when `isHosteler: true` | `students.service.ts` (`create`, `update`), `fees.service.ts` | Convert `branch.hostelFee` & `branch.messFee` to integer paise ($\times 100$); create/link system `FeeStructure`; generate installments |
| **FEE-02** | Store amounts as integer paise (`Int`), enforce branch isolation, preserve ledger immutability, prevent duplicate generation | `students.service.ts` (`update`, `transferBatch`), `schema.prisma` | PostgreSQL transaction-scoped advisory locks; `amountDue` stored as `Int`; existing installments never deleted on update or transfer |
| **REP-01** | Scope `generateReportCardPdf` to active branch and `deletedAt: null` | `exams.service.ts` (`generateReportCardPdf`), `exams.service.spec.ts` | Verify `student.findFirst` with `{ id, branchId, deletedAt: null }` and `exam.findFirst` with `{ id, branchId }`; explicit `NotFoundException` |
| **REP-02** | Harden PDF generation & R2 presigned URL handling with structured responses | `exams.service.ts` (`generateReportCardPdf`), `exams.service.spec.ts` | Distinguish upload failure (`ServiceUnavailableException`) from presigning failure (`BadGatewayException`); handle PDF stream errors; sanitize secrets |
