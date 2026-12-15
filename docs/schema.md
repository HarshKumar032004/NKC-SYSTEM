> Last verified against codebase: 2026-12-15
> Update this file when: any Prisma migration runs, a column is added/changed/removed, or a new enum value is introduced.

# NKC IMS — Database Schema Reference

**Engine:** PostgreSQL 16  
**ORM:** Prisma (schema at `apps/backend/prisma/schema.prisma`)  
**Connection:** Via PgBouncer on port **6432** (transaction mode). Direct port 5432 used only for migrations.  
**Money:** All monetary values are **integer paise/cents** (Int column type). Never float.  
**Timestamps:** All datetime columns use `@db.Timestamptz` (timezone-aware).  
**Soft delete:** `deleted_at Timestamptz?` on `students`, `enrollments`, `fee_invoices`. All queries on these tables must filter `deletedAt: null`.

---

## Enums

| Enum | Values |
|---|---|
| `Gender` | `MALE` `FEMALE` `OTHER` |
| `BloodGroup` | `A_POS` `A_NEG` `B_POS` `B_NEG` `AB_POS` `AB_NEG` `O_POS` `O_NEG` |
| `StudentStatus` | `ENROLLED` `SUSPENDED` `ALUMNI` `WITHDRAWN` |
| `EnrollmentStatus` | `ACTIVE` `DROPPED` `COMPLETED` `TRANSFERRED` |
| `AttendanceStatus` | `PRESENT` `ABSENT` `LATE` `EXCUSED` |
| `FeeStatus` | `PENDING` `PAID` `OVERDUE` `WAIVED` |
| `AuditAction` | `CREATE` `UPDATE` `DELETE` `LOGIN` `LOGOUT` `PASSWORD_CHANGE` `EXPORT` `PAYMENT` `ISSUE` `SECURITY` `NO_DUES_CERTIFICATE_GENERATED` `EXAM_MARKS_CSV_UPLOADED` `WHATSAPP_DISPATCH` |
| `LeadStatus` | `NEW` `CONTACTED` `DEMO_SCHEDULED` `COUNSELED` `ADMISSION_PENDING` `CONVERTED` `LOST` |
| `InstallmentStatus` | `PENDING` `PARTIALLY_PAID` `PAID` `OVERDUE` `WAIVED` |
| `PaymentMethod` | `CASH` `UPI` `BANK_TRANSFER` `CHEQUE` `CARD` `ONLINE` `SWAP_MACHINE` `OTHER` |
| `PaymentStatus` | `SUCCESS` `FAILED` `PENDING` |
| `BankAccountCategory` | `TUITION` `HOSTEL_MESS` `AMENITIES` `OTHER` `GENERAL` |
| `BranchAcademicLevel` | `JUNIOR` `SENIOR` |
| `HostelRoomType` | `AC` `NON_AC` |
| `CashTransactionDirection` | `INFLOW` `OUTFLOW` |
| `CashTransactionCategory` | `FEE_COLLECTION` `HOSTEL_MESS` `FINE` `INVENTORY_PURCHASE` `EXPENSE` `CASH_DEPOSIT` `OTHER` |
| `BankTransactionDirection` | `CREDIT` `DEBIT` `MANUAL_ADJUSTMENT` |
| `BankTransactionSourceType` | `FEE_PAYMENT` `MAINTENANCE_EXPENSE` `INVENTORY_PURCHASE` `PAYROLL` `MANUAL_BALANCE_UPDATE` |
| `FeeSplitHead` | `TUITION` `HOSTEL` `MESS` `OTHER` |
| `PaymentType` | `LUMP_SUM` `INSTALLMENT` |
| `DayOfWeek` | `MONDAY` `TUESDAY` `WEDNESDAY` `THURSDAY` `FRIDAY` `SATURDAY` `SUNDAY` |
| `ExamStatus` | `SCHEDULED` `DONE` `MARKING` `PUBLISHED` |
| `NotificationRecipientType` | `STUDENT` `GUARDIAN` `STAFF` |
| `NotificationChannel` | `IN_APP` `WHATSAPP` `SMS` `EMAIL` |
| `NotificationStatus` | `QUEUED` `SENT` `DELIVERED` `FAILED` |
| `PayrollStatus` | `PENDING` `PROCESSED` `PAID` |
| `InventoryCategory` | `BOOK` `STUDY_MATERIAL` `UNIFORM` `LAB_KIT` `STATIONERY` `ID_ACCESSORIES` `MERCH` `EQUIPMENT` `CONSUMABLE` `FURNITURE` `CLEANING_ITEMS` `OTHER` |
| `FeeChargeType` | `TUITION_INSTALLMENT` `HOSTEL_MESS` `COMBINED_INSTALLMENT` `INVENTORY_ITEM` `FINE` `OTHER` |
| `InventoryIssueType` | `STUDENT_ISSUE` `INTERNAL_USE` `RESTOCK` `ADJUSTMENT` |
| `StockTransactionType` | `IN` `OUT` |
| `ExpenseCategory` | `ELECTRICAL` `PLUMBING` `HVAC_AC` `FURNITURE` `CLEANING_HOUSEKEEPING` `IT_EQUIPMENT` `INTERNET_UTILITIES` `RENT_LEASE` `SECURITY` `TRANSPORT_FUEL` `MESS_KITCHEN` `BUILDING_REPAIR` `STATIONERY_SUPPLIES` `ELECTRONICS` `MAINTENANCE` `STATIONERY` `UTILITIES` `OTHER` |
| `ExpenseStatus` | `PENDING` `RESOLVED` |
| `MaintenancePriority` | `LOW` `MEDIUM` `HIGH` `URGENT` |
| `MaintenanceWorkStatus` | `REPORTED` `IN_PROGRESS` `COMPLETED` `CANCELLED` |
| `ExpensePaymentStatus` | `UNPAID` `PARTIAL` `PAID` |
| `EmployeeCategory` | `TEACHER` `LAB_ASSISTANT` `OFFICE_STAFF` `COUNSELOR` `RECEPTIONIST` `ACCOUNTANT` `WARDEN` `LIBRARIAN` `GATE_GUARD` `COOK` `DRIVER` `HELPER` `MAID` `PEON` `CLEANER` `MAINTENANCE_STAFF` `OTHER` |
| `EmploymentType` | `FULL_TIME` `PART_TIME` `CONTRACT` `DAILY_WAGE` |
| `PaymentFrequency` | `MONTHLY` `WEEKLY` `DAILY` |
| `EmployeeStatus` | `ACTIVE` `ON_LEAVE` `INACTIVE` `TERMINATED` |
| `EmployeeDocumentType` | `ID_PROOF` `RESUME` `JOINING_LETTER` `POLICE_VERIFICATION` `DRIVING_LICENSE` `EXPERIENCE_CERT` `OTHER` |
| `HostelStayStatus` | `ACTIVE_HOSTELER` `LEFT_TO_DAY_SCHOLAR` `COMPLETED` |
| `StudentFineComplaintType` | `FINE` `COMPLAINT` |
| `StudentFineComplaintStatus` | `OPEN` `PAID` `WAIVED` `RESOLVED` |
| `RoomType` | `CLASSROOM` `SCIENCE_LAB` `COMPUTER_LAB` `SEMINAR_HALL` `AUDITORIUM` `LIBRARY` `OFFICE` `OTHER` |
| `AdmissionKitCategory` | `BAG` `MODULE` `APPAREL` `ACCESSORY` `OTHER` |
| `InventorySettlementStatus` | `FREE_ADMISSION_KIT` `CHARGED_TO_FEE_LEDGER` `PAID_ON_ISSUE` `SUPER_ADMIN_SETTLED` |
| `WhatsappCategory` | `ABSENT` `EXAM_RESULT` `FINE` `COMPLAIN` `FEE_DEFAULTER` `PREVIOUS_FEE_DEFAULTER` |
| `WhatsappTemplateStatus` | `DRAFT` `PENDING` `APPROVED` `REJECTED` |
| `WhatsappDeliveryStatus` | `QUEUED` `SENT` `DELIVERED` `READ` `FAILED` |
| `WhatsappProviderMode` | `MOCK` `CLOUD_API` |

---

## Tables

### `branches` (`@@map("branches")`)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `name` | VarChar(150) | |
| `receipt_display_name` | VarChar(150)? | Optional print label for Money Receipts (e.g. `Senior Branch`) |
| `academic_level` | BranchAcademicLevel | Default `SENIOR` (`JUNIOR` \| `SENIOR`) |
| `code` | VarChar(20) | UNIQUE |
| `address` | Text | |
| `contact_phone` | VarChar(20) | |
| `email` | VarChar(255)? | |
| `city`, `state`, `zip_code` | VarChar | |
| `manager_name` | VarChar(150)? | |
| `hostel_fee` | Decimal(10,2) | Default 0 — informational only, NOT auto-added to installments |
| `mess_fee` | Decimal(10,2) | Default 0 — informational only |
| `settings` | Json | Default `{}` |
| `is_active` | Boolean | Default true |
| `created_at`, `updated_at` | Timestamptz | |

### `roles`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `name` | VarChar(50) | UNIQUE — portal roles: `SUPER_ADMIN`, `BRANCH_ADMIN`, `FACULTY`, `TEACHER`, `COUNSELOR`, `ACCOUNTANT`, `RECEPTIONIST`, `STAFF` (+ legacy `STUDENT` excluded from portal/staff UI) |
| `description` | Text? | |
| `is_system` | Boolean | System roles cannot be deleted |

### `permissions`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `resource` | VarChar(100) | Plural lowercase (e.g. `students`, `fees`, `audit_logs`) |
| `action` | VarChar(50) | `create`, `read`, `update`, `delete`, `manage` |
| Unique | | `(resource, action)` |

### `role_permissions` (join table)
- PK: `(role_id, permission_id)` — both FK with Cascade delete

### `academic_sessions` (`@@map("academic_sessions")`)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK → `branches` | RLS branch-isolated |
| `name` | VarChar(50) | Academic session label (e.g. `2026-27`); unique per branch |
| `start_date` | Date | |
| `end_date` | Date | Strictly after `start_date` |
| `is_current` | Boolean | Default false — transactionally unique per branch |
| `is_active` | Boolean | Default true |
| `created_at`, `updated_at` | Timestamptz | |
- **Unique:** `(branch_id, name)`
- **Indexes:** `(branch_id, is_current)`, `(branch_id, is_active)`

### `users`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `email` | VarChar(255) | UNIQUE |
| `name` | VarChar(150)? | Staff display name (backfilled from teacher profiles / email) |
| `phone` | VarChar(20)? | Staff contact phone |
| `designation` | VarChar(100)? | Staff title / designation |
| `password_hash` | Text | argon2id |
| `role_id` | UUID FK → `roles` | |
| `branch_id` | UUID FK → `branches` | |
| `is_active` | Boolean | Default true |
| `mfa_enabled` | Boolean | Default false — `SUPER_ADMIN` only |
| `mfa_secret` | Text? | Active TOTP secret |
| `mfa_pending_secret` | Text? | Unconfirmed secret (pre-verification) |
| `reset_token_hash` | Text? | ⚠️ **UNUSED** — tokens stored in Redis, not here |
| `reset_token_expires` | Timestamptz? | ⚠️ **UNUSED** — see above |
| `last_login_at` | Timestamptz? | Populated atomically on login / `verifyMfa` |
| `created_at`, `updated_at` | Timestamptz | |
- **Indexes:** `(branch_id, created_at)`, `(branch_id, is_active)`

### `students`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `enrollment_number` | VarChar(30) | UNIQUE — format: `YYMMCC0001` (10 digits, or legacy `NKC-...`) |
| `roll_number` | VarChar(30)? | UNIQUE — format: `YYYYCCOS001` (10 digits) |
| `first_name`, `last_name` | VarChar(100) | |
| `dob` | Date | |
| `gender` | Gender enum | |
| `blood_group` | BloodGroup? | |
| `category` | VarChar(40)? | |
| `nationality` | VarChar(80)? | |
| `branch_id` | UUID FK → `branches` | |
| `course_id` | UUID FK → `courses`? | Nullable / deprecated legacy FK (`SET NULL`); new admissions use `session_id` + `Batch` |
| `session_id` | UUID FK → `academic_sessions`? | Nullable on legacy rows; required on new admissions (`SET NULL`) |
| `status` | StudentStatus | Default `ENROLLED` |
| `photo_url` | Text? | |
| `address` | Text? | |
| `city`, `state` | VarChar(100)? | |
| `pincode` | VarChar(12)? | |
| `emergency_contact_name` | VarChar(150)? | |
| `emergency_contact_phone` | VarChar(20)? | |
| `email`, `phone` | VarChar? | |
| `aadhar_number` | VarChar(20)? | UNIQUE |
| `admission_date` | Date | Default now() |
| `previous_school` | VarChar(255)? | |
| `academic_level` | BranchAcademicLevel? | Optional student-level Junior/Senior designation |
| `is_hosteler` | Boolean | Default false |
| `hostel_room_type` | HostelRoomType? | `AC` \| `NON_AC` (when hosteler) |
| `has_laundry` | Boolean | Default false (adds `laundry_fee` to Amenities head) |
| `discount_percent` | Decimal(5,2) | Default 0 (mirrored to `tuition_discount_percent`) |
| `tuition_discount_percent` | Decimal(5,2) | Default 0 — applied strictly to Tuition Fee ONLY |
| `tuition_discount_amount` | Int | **Paise** (computed tuition rebate total) |
| `payment_type` | PaymentType | Default `LUMP_SUM` |
| `admitted_by_id` | UUID? FK → `users` | Staff/counselor who admitted the student (`SET NULL`) |
| `created_at`, `updated_at` | Timestamptz | |
| `deleted_at` | Timestamptz? | **Soft delete** — always filter `deletedAt: null` |
- **Indexes:** `(branch_id, created_at)`, `(branch_id, status)`, `(branch_id, deleted_at, created_at)`, `(branch_id, status, admission_date)`, `(branch_id, session_id)`, `(branch_id, course_id)`, `(branch_id, admitted_by_id)`, `(branch_id, roll_number)`

### `documents`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `student_id` | UUID FK → `students` | Cascade delete |
| `file_name` | VarChar | |
| `file_key` | VarChar | UNIQUE — Supabase storage path (NOT a full URL) |
| `mime_type` | VarChar | |
| `size_bytes` | Int | |
| `created_at` | Timestamptz | |
- **Index:** `(student_id)`

### `guardians`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `student_id` | UUID FK → `students` | Cascade delete |
| `name` | VarChar | |
| `relationship` | VarChar | |
| `phone` | VarChar? | Used for SMS fee reminders |
| `email` | VarChar? | |
| `occupation` | VarChar? | |
| `is_primary` | Boolean | Designates primary guardian |

### `courses` *(Legacy / Deprecated)*
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK → `branches` | |
| `name` | VarChar | |
| `code` | VarChar(20) | Unique per branch |
| `semester` | Int | |
| `base_fee` | Decimal(10,2) | Legacy informational field (preserves historical rows; not required for Batches/Leads/Students) |
- **Unique:** `(branch_id, code)`

### `batches`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `course_id` | UUID FK → `courses`? | Nullable / deprecated (`ON DELETE SET NULL`) — Batches are standalone under Academic Sessions |
| `session_id` | UUID FK → `academic_sessions`? | Nullable on legacy rows; required on new batches (`SET NULL`) |
| `branch_id` | UUID FK → `branches` | |
| `name` | VarChar | Standalone class/cohort names: `7th`–`12th`, `NEET`, `JEE`, etc. |
| `capacity` | Int | Default 60 |
| `start_date`, `end_date` | Date | |
- **Indexes:** `(branch_id, session_id)`

### `enrollments`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `student_id` | UUID FK → `students` | |
| `batch_id` | UUID FK → `batches` | |
| `session_id` | UUID FK → `academic_sessions`? | Tracks enrollment academic session (`SET NULL`) |
| `status` | EnrollmentStatus | Default `ACTIVE` |
| `created_at` | Timestamptz | |
| `deleted_at` | Timestamptz? | **Soft delete** |
- **Unique:** `(student_id, batch_id)` — one enrolment per student-batch pair
- **Indexes:** `(batch_id, status)`, `(student_id, status, deleted_at)`, `(batch_id, status, deleted_at)`, `(student_id, session_id)`, `(batch_id, session_id)`

### `attendance_records`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `student_id` | UUID FK | |
| `batch_id` | UUID FK | |
| `branch_id` | UUID FK | |
| `date` | Date | |
| `status` | AttendanceStatus | |
| `remarks` | Text? | |
- **Unique:** `(student_id, date, batch_id)`
- **Indexes:** `(batch_id, date)`, `(branch_id, date)`, `(branch_id, batch_id, date)`, `(branch_id, date, status)`

### `exams`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK | |
| `batch_id` | UUID FK | |
| `session_id` | UUID FK → `academic_sessions`? | Defaults to batch `session_id` on create (`SET NULL`) |
| `name` | VarChar | |
| `exam_date` | Date | |
| `total_marks` | Int | |
| `status` | ExamStatus | Default `SCHEDULED` |
| `invigilator_id` | UUID FK → `teacher_profiles`? | Nullable |
| `room_id` | UUID FK → `rooms`? | Optional exam venue (`SET NULL`) |
- **Indexes:** `(branch_id, status, exam_date)`, `(branch_id, session_id)`, `(branch_id, room_id)`

### `exam_subjects`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `exam_id` | UUID FK → `exams` | Cascade delete |
| `name` | VarChar | |
| `max_marks` | Int | |
| `passing_marks` | Int | |

### `exam_results`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `exam_id` | UUID FK → `exams` | Cascade delete |
| `student_id` | UUID FK → `students` | Cascade delete |
| `subject_id` | UUID FK → `exam_subjects` | Cascade delete |
| `marks_obtained` | Float | `DOUBLE PRECISION` (0..maxMarks) |
| `is_absent` | Boolean | Default `false` |
| `remarks` | Text? | |
- **Unique:** `(exam_id, student_id, subject_id)`

### `grade_scales`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK | |
| `grade` | VarChar(5) | e.g. `A+`, `B` |
| `min_percentage`, `max_percentage` | Float | |

### `fee_invoices` (legacy)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `student_id` | UUID FK | |
| `session_id` | UUID FK → `academic_sessions`? | Nullable (`SET NULL`) |
| `amount` | Decimal | |
| `status` | FeeStatus | |
| `due_date` | Date | |
| `paid_date` | Date? | |
| `deleted_at` | Timestamptz? | Soft delete |
- **Indexes:** `(status, paid_date)`, `(status, amount)`, `(session_id)`
- Used in dashboard KPI revenue query (`status = PAID AND paid_date >= start of month`). Not the primary fee tracking model (that is `fee_installments`).

### `fee_structures`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK | |
| `course_id` | UUID FK → `courses`? | Optional course template linkage (`SET NULL`) |
| `batch_id` | UUID FK → `batches`? | Optional batch template linkage (`SET NULL`) |
| `session_id` | UUID FK → `academic_sessions`? | Required on new fee structures (`SET NULL`) |
| `name` | VarChar | |
| `tuition_amount` | Int | **Paise/cents** |
| `hostel_amount` | Int | **Paise/cents** — included only if student `isHosteler` |
| `hostel_ac_fee` | Int | **Paise** — AC hostel fee when `hostelRoomType = 'AC'` |
| `hostel_non_ac_fee` | Int | **Paise** — Non-AC hostel fee when `hostelRoomType = 'NON_AC'` |
| `mess_amount` | Int | **Paise/cents** — included only if student `isHosteler` |
| `laundry_fee` | Int | **Paise** — added to Amenities (`OTHER` component) when `hasLaundry = true` |
| `other_amount` | Int | **Paise/cents** |
| `admission_tuition_amount` | Int | **Paise** — upfront admission-time tuition fee |
| `admission_hostel_amount` | Int | **Paise** — upfront admission-time hostel fee (hostelers only) |
| `admission_mess_amount` | Int | **Paise** — upfront admission-time mess fee (hostelers only) |
| `admission_other_amount` | Int | **Paise** — upfront admission-time other fee |
| `total_amount` | Int | **Paise/cents** (sum of regular components) |
| `default_installments` | Int | Default `1` (`1..12`) |
| `installment_interval_days` | Int | Default `30` |
| `is_archived` | Boolean | Default false — filter `isArchived: false` in queries |
- **Indexes:** `(branch_id, is_archived)`, `(branch_id, session_id)`, `(branch_id, course_id)`, `(branch_id, batch_id)`

### `fee_installments`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `student_id` | UUID FK → `students` | Nullable (`SET NULL`) — session tracking for fee carryover & No-Dues breakdown uses `fee_installments.session_id` |
| `session_id` | UUID FK → `academic_sessions`? | Nullable (`SET NULL`) |
| `fee_structure_id` | UUID FK → `fee_structures` | |
| `charge_type` | FeeChargeType | Default `COMBINED_INSTALLMENT` (incl. `INVENTORY_ITEM`, `FINE`) |
| `installment_number` | Int? | `1..N` sequence number |
| `total_installments` | Int? | Total installments in assigned plan |
| `label` | VarChar(200)? | Descriptive charge/tranche label |
| `base_amount` | Int | **Paise** gross before percentage discount |
| `tuition_component` | Int | **Paise** |
| `hostel_component` | Int | **Paise** |
| `mess_component` | Int | **Paise** |
| `other_component` | Int | **Paise** |
| `is_admission_fee` | Boolean | Default false (`true` for upfront Admission-Time Fee tranches) |
| `discount_percent` | Decimal(5,2) | Default `0` (strictly tuition rebate) |
| `discount_amount` | Int | **Paise** |
| `amount_due` | Int | **Paise/cents** (net payable) |
| `amount_paid` | Int | **Paise/cents** — starts at 0 |
| `status` | InstallmentStatus | Default `PENDING` (`OVERDUE` dynamically evaluated on read) |
| `due_date` | Date | |
- **Indexes:** `(student_id, status)`, `(student_id, due_date)`, `(status, due_date)`, `(fee_structure_id)`, `(student_id, charge_type)`

### `payment_transactions`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `student_id` | UUID FK | |
| `branch_id` | UUID FK | |
| `amount` | Int | **Paise/cents** |
| `payment_method` | PaymentMethod | |
| `reference_number` | Text? | For UPI/cheque/online |
| `status` | PaymentStatus | Always `SUCCESS` at creation time |
| `receipt_date`, `transaction_date` | Date? | Printed receipt & TX-Date |
| `created_at` | Timestamptz | |
- Has one-to-one `receipt` and `splits[]` (`FeePaymentSplit`)

### `receipts`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `transaction_id` | UUID FK → `payment_transactions` | UNIQUE |
| `receipt_number` | VarChar | UNIQUE — continuous global seq (`1001`, `1002`, ...) or legacy `REC/...` |
| `document_url` | Text? | R2 **object key** (not a full URL); presigned URL or binary PDF stream on demand |
| `receipt_date`, `transaction_date` | Date / Date? | Official NKC receipt dates |
| `receipt_branch_id`, `receipt_branch_name` | UUID? / VarChar(150)? | Selected campus print label |
| `received_from`, `student_address_snapshot` | VarChar? / Text? | Snapshot payer & address |
| `batch_name_snapshot`, `session_name_snapshot` | VarChar? | Snapshot Batch & Session |
| `payment_mode_label`, `utr_cheque_numbers` | VarChar? | Printed mode & combined UTR/Cheque ref(s) |
| `remaining_tuition_fee`, `remaining_hostel_fee`, `remaining_mess_fee`, `remaining_other_fee` | Int | **Paise** post-receipt balances printed on NKC Money Receipt |
| `remaining_hostel_mess_till_present_month`, `remaining_other_fee_till_present_month` | Int | **Paise** post-receipt unpaid Hostel+Mess & Other/Amenities dues due `<= end of current month` |
| `collected_by_id`, `collected_by_name`, `remarks` | UUID? / VarChar? / Text? | Collector signatory & audit note |
| `created_at` | Timestamptz | |

### `receipt_sequences` (`@@map("receipt_sequences")`, RLS enabled)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID? FK → `branches` | Nullable (`NULL` = institute-wide shared continuous sequence) |
| `scope_key` | VarChar(60) | UNIQUE (`GLOBAL`) |
| `last_number` | Int | Default `1000` (auto-advances past higher edited receipt numbers) |
| `prefix` | VarChar(20)? | |
| `updated_at` | Timestamptz | |

### `bank_accounts` (`@@map("bank_accounts")`, RLS enabled)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID? FK → `branches` | Nullable (`NULL` = institute-wide shared reference accounts `...025`, `...023`, `...017`) |
| `account_number` | VarChar(60) | UNIQUE |
| `account_label`, `bank_name` | VarChar(150) | Display label & bank name |
| `default_fee_category` | BankAccountCategory | `HOSTEL_MESS` (`025`), `TUITION` (`023`), `AMENITIES` (`017`), `OTHER`, `GENERAL` |
| `current_balance` | BigInt | **Exact integer paise** (serialized as JSON `number`) |
| `is_active`, `updated_by_id` | Boolean / UUID? | |
| `created_at`, `updated_at` | Timestamptz | |

### `bank_account_transactions` (`@@map("bank_account_transactions")`, RLS enabled)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id`, `bank_account_id` | UUID FKs | Strict tenant isolation on `branch_id` |
| `direction` | BankTransactionDirection | `CREDIT` \| `DEBIT` \| `MANUAL_ADJUSTMENT` |
| `amount`, `balance_before`, `balance_after` | BigInt | **Exact integer paise** |
| `source_type`, `source_id` | Enum / VarChar(80)? | `FEE_PAYMENT`, `MAINTENANCE_EXPENSE`, `PAYROLL`, `MANUAL_BALANCE_UPDATE`, `INVENTORY_PURCHASE` |
| `reference_no`, `remarks`, `recorded_by_id`, `created_at` | VarChar / Text / UUID / Timestamptz | Immutable bank passbook ledger |

### `fee_payment_splits` (`@@map("fee_payment_splits")`, RLS enabled)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id`, `transaction_id`, `receipt_id` | UUID FKs | Tenant-isolated split rows |
| `fee_head` | FeeSplitHead | `TUITION` \| `HOSTEL` \| `MESS` \| `OTHER` |
| `amount` | Int | **Paise** applied FIFO to matching head dues |
| `bank_account_id`, `utr_number`, `installment_id` | UUID? / VarChar? / UUID? | Linked bank credit & settled installment |

### `cash_transactions` (`@@map("cash_transactions")`, RLS enabled)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK → `branches` | Direct PostgreSQL FORCE RLS + `nkc_app` grants |
| `transaction_date` | Timestamptz | Default now() |
| `direction`, `entry_type` | CashTransactionDirection / VarChar(20) | `INFLOW`/`OUTFLOW` & `RECEIVED`/`DEPOSIT`/`PAID` |
| `category`, `custom_category` | CashTransactionCategory / VarChar? | `FEE_COLLECTION`, `HOSTEL_MESS`, `FINE`, `INVENTORY_PURCHASE`, `EXPENSE`, `CASH_DEPOSIT`, `OTHER` |
| `amount` | Int | **Paise** |
| `description`, `party_name` | Text / VarChar? | |
| `reference_type`, `reference_id` | VarChar? | Auto-sync origin (`FEE_PAYMENT`, `MAINTENANCE_EXPENSE`, `INVENTORY_PURCHASE`, `PAYROLL`, `MANUAL`) |
| `created_by_id`, `updated_by_id`, `last_edit_reason` | UUID / UUID? / Text? | Mandatory edit reason + permanent `AuditLog` diff on edits |
| `created_at`, `updated_at` | Timestamptz | |
- **Indexes:** `(branch_id, transaction_date DESC)`, `(branch_id, direction, category)`, `(branch_id, reference_type, reference_id)`

### `rooms`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK | |
| `name` | VarChar(100) | |
| `capacity` | Int | |
| `room_type` | RoomType | Default `CLASSROOM` |
| `floor` | VarChar(50)? | |
| `building` | VarChar(100)? | |
| `facilities` | String[] | Default `{}` |
| `description` | Text? | |
| `is_active` | Boolean | Default `true`; inactive rooms blocked from new scheduling |
| `is_archived` | Boolean | Soft-archive via `DELETE /rooms/:id` |
- **Indexes:** `(branch_id, is_archived)`, `(branch_id, room_type)`, `(branch_id, is_active)`

### `timetable_sessions`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK | |
| `batch_id` | UUID FK | |
| `teacher_id` | UUID FK → `teacher_profiles` | |
| `room_id` | UUID FK → `rooms` | |
| `subject_id` | UUID FK → `subjects`? | |
| `day_of_week` | DayOfWeek | |
| `start_time`, `end_time` | VarChar(5) | HH:mm string — **not a time type** |
- **Indexes:** `(branch_id, day_of_week)`, `(teacher_id, day_of_week)`, `(room_id, day_of_week)`, `(batch_id, day_of_week)`
- Conflict detection compares `start_time`/`end_time` as strings — works correctly only for HH:mm format

### `notices`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `created_by_id` | UUID FK → `users` | |
| `title`, `body` | Text | |
| `audience` | VarChar(20) | `ALL \| STUDENTS \| FACULTY \| STAFF` |
| `published_at` | Timestamptz | |
| `expires_at` | Timestamptz? | |
- ⚠️ **No `branch_id` column** — notices are currently global across all branches (known issue; dashboard KPI query doesn't filter by branch)

### `audit_logs` (append-only, RLS enabled)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `user_id` | UUID FK → `users` | SetNull on delete |
| `branch_id` | UUID FK → `branches`? | Nullable (global/system events) |
| `student_id` | UUID FK → `students`? | Nullable (`SET NULL`) — direct student profile audit indexing |
| `branch_name` | VarChar(150)? | Denormalized branch name snapshot |
| `actor_name` | VarChar(150)? | Denormalized actor display snapshot |
| `actor_role` | VarChar(50)? | |
| `module` | VarChar(60)? | `AUTH`, `STUDENTS`, `FEES`, `EMPLOYEES`, `SETTINGS`, etc. |
| `action` | AuditAction | |
| `entity` | VarChar | e.g. `Student`, `Employee`, `InstituteSettings` |
| `entity_id` | VarChar | |
| `summary` | VarChar(500)? | Human-readable summary |
| `old_data` | Json? | Sanitized before write |
| `new_data` | Json? | Sanitized before write |
| `metadata` | Json? | Sanitized request context |
| `ip_address` | VarChar(45) | IPv6-safe |
| `user_agent` | Text? | |
| `created_at` | Timestamptz | |
- **No `updated_at`** — strictly immutable, never UPDATE/DELETE (`BEFORE DELETE` PostgreSQL trigger enforces permanent retention; test teardown allowed only on `*test*` DBs with `app.allow_test_cleanup = 'true'`)
- **Indexes:** `(user_id, created_at)`, `(branch_id, created_at)`, `(branch_id, student_id, created_at)`, `(module, created_at)`, `(entity, entity_id)`, `(entity, entity_id, created_at)`, `(action, created_at)`

### `student_hostel_stays` (`@@map("student_hostel_stays")`, RLS enabled)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK → `branches` | RLS branch-isolated |
| `student_id` | UUID FK → `students` | OnDelete Cascade |
| `session_id` | UUID FK → `academic_sessions`? | Nullable (`SET NULL`) |
| `check_in_date` | Date | |
| `leave_date` | Date? | Nullable — set when leaving hostel / transitioning to Day Scholar |
| `hostel_name` | VarChar(120)? | |
| `room_no` | VarChar(60)? | |
| `status` | HostelStayStatus | Default `ACTIVE_HOSTELER` |
| `remarks` | Text? | |
| `recorded_by_id`, `updated_by_id` | UUID FK → `users` | |
| `created_at`, `updated_at` | Timestamptz | |
- **Indexes:** `(branch_id, student_id)`, `(branch_id, status)`, `(student_id, check_in_date)`

### `student_fines_complaints` (`@@map("student_fines_complaints")`, RLS enabled)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK → `branches` | RLS branch-isolated |
| `student_id` | UUID FK → `students` | OnDelete Cascade |
| `session_id` | UUID FK → `academic_sessions`? | Nullable (`SET NULL`) |
| `type` | StudentFineComplaintType | `FINE` or `COMPLAINT` |
| `title` | VarChar(200) | |
| `description` | Text | |
| `incident_date` | Date | |
| `fine_amount` | Int | **Paise** (`0` for complaints, `>= 100` for fines) |
| `fee_installment_id` | UUID FK → `fee_installments`? | Unique nullable link to generated `FINE` installment |
| `status` | StudentFineComplaintStatus | Default `OPEN` (`PAID` auto-synced when installment settles) |
| `recorded_by_id`, `resolved_by_id` | UUID FK → `users` | |
| `resolved_at` | Timestamptz? | |
| `resolution_remarks` | Text? | |
| `created_at`, `updated_at` | Timestamptz | |
- **Indexes:** `(branch_id, student_id, type)`, `(branch_id, status)`, `(fee_installment_id)`

### `leads`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK | |
| `assigned_counselor_id` | UUID FK → `users`? | Nullable |
| `course_id` | UUID FK → `courses`? | Nullable / deprecated (`SET NULL`) |
| `session_id` | UUID FK → `academic_sessions`? | Nullable on legacy rows; required on new leads (`SET NULL`) |
| `batch_id` | UUID FK → `batches`? | Optional target batch (`SET NULL`) for Session + Batch admissions funnel |
| `name` | VarChar | |
| `father_name` | VarChar(150)? | Guardian/Father name (prefilled on conversion) |
| `phone` | VarChar | |
| `email` | VarChar? | |
| `address` | Text? | Prefilled on student conversion |
| `comments` | Text? | Counseling / lead remarks |
| `source` | VarChar(50)? | e.g. `WALK_IN`, `REFERRAL`, `ONLINE` |
| `status` | LeadStatus | Default `NEW` |
| `created_at`, `updated_at` | Timestamptz | |
- **Indexes:** `(branch_id, created_at)`, `(branch_id, updated_at)`, `(branch_id, status, updated_at)`, `(branch_id, session_id)`, `(branch_id, batch_id)`, `(branch_id, course_id)`

### `lead_follow_ups`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `lead_id` | UUID FK → `leads` | Cascade delete |
| `performed_by_id` | UUID FK → `users` | |
| `notes` | Text | |
| `contact_method` | VarChar(50) | e.g. `PHONE`, `EMAIL`, `IN_PERSON` |
| `outcome` | VarChar? | |
| `next_follow_up_date` | Date? | |
| `created_at` | Timestamptz | |

### `subjects`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK | |
| `name` | VarChar | |
- **Unique:** `(branch_id, name)`

### `teacher_profiles`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `user_id` | UUID FK → `users`? | **Nullable** — teachers can exist without login accounts |
| `branch_id` | UUID FK | |
| `name` | VarChar | |
| `phone`, `address`, `specialization` | VarChar? | |
| `base_salary` | Int | **Paise** — monthly flat pay |
| `hourly_rate` | Int | **Paise** — per-hour rate (overrides base_salary in payroll if > 0) |
| `joining_date` | Date | |

### `teacher_subjects` (join)
- PK: `(teacher_id, subject_id)` — both FK

### `employees` (unified staff directory, RLS enabled)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK → `branches` | |
| `employee_code` | VarChar(30) | Advisory-locked `EMP-XXX` per branch |
| `first_name`, `last_name` | VarChar(100) | |
| `category` | EmployeeCategory | 17 roles (`TEACHER`..`OTHER`) |
| `designation`, `department` | VarChar? | |
| `photo_url` | Text? | Raw R2 key (`r2/...`) signed on read |
| `dob`, `joining_date` | Date | |
| `gender`, `blood_group` | Enum? | |
| `phone`, `alternate_phone`, `email` | VarChar | |
| `address`, `city`, `state`, `pincode` | Text/VarChar? | |
| `emergency_contact_name`, `emergency_contact_phone` | VarChar? | |
| `employment_type`, `shift_timing`, `payment_frequency` | Enum/VarChar | |
| `base_salary`, `hourly_rate` | Int | **Paise** |
| `bank_name`, `bank_account_no`, `ifsc_code`, `upi_id`, `pan_number`, `gov_id_type`, `gov_id_last4` | VarChar? | Masked in audit logs |
| `status` | EmployeeStatus | `ACTIVE` / `ON_LEAVE` / `INACTIVE` / `TERMINATED` |
| `teacher_profile_id` | UUID? Unique FK → `teacher_profiles` | Synced for `TEACHER` |
| `user_id` | UUID? Unique FK → `users` | |
- **Unique:** `(branch_id, employee_code)`

### `employee_documents` (RLS enabled)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK → `branches` | |
| `employee_id` | UUID FK → `employees` | Cascade delete |
| `title`, `doc_type`, `file_name`, `file_key` | VarChar | Unique `file_key` in Cloudflare R2 |
| `mime_type`, `size_bytes`, `uploaded_at` | VarChar/Int/Timestamptz | Verified via R2 `HeadObjectCommand` |

### `payroll_records`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `teacher_id` | UUID? FK → `teacher_profiles` | Nullable (populated for Teachers) |
| `employee_id` | UUID? FK → `employees` | Unified FK for Teaching & Non-Teaching staff |
| `branch_id` | UUID FK | |
| `month` | SmallInt | 1–12 |
| `year` | SmallInt | e.g. 2026 |
| `amount_paid` | Int | **Paise** — calculated by system |
| `bonus`, `deductions` | Int | **Paise** — manually adjusted |
| `status` | PayrollStatus | Default `PENDING` |
| `payment_date` | Timestamptz? | Set when status → `PAID` |
| `payment_mode`, `payment_reference` | PaymentMethod? / VarChar(150)? | Settlement mode (`CASH` syncs Cash Ledger) & UTR ref |
| `bank_account_id` | UUID? FK → `bank_accounts` | Selected payout reference bank account |
| `bank_deducted_amount` | Int | **Paise** already debited from bank account |
- **Unique:** `(teacher_id, month, year)`, `(employee_id, month, year)`

### `inventory_items`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK | |
| `name` | VarChar | |
| `category` | InventoryCategory | |
| `custom_category`, `custom_label` | VarChar? | Free-text label when `OTHER` or custom tag is entered |
| `sku` | VarChar | |
| `price` | Int | **Paise** (student issue price) |
| `unit_purchase_cost` | Int | **Paise** (latest purchase cost/unit, default `0`) |
| `unit` | VarChar(30) | Default `'pcs'` |
| `is_student_issuable` | Boolean | Default `false` |
| `is_paid_for_student` | Boolean | Default `false` — auto-generates `FeeInstallment` when issued |
| `stock_quantity` | Int | |
| `min_stock_threshold` | Int | Low-stock alert threshold |
| `last_invoice_number` | VarChar(120)? | Latest supplier invoice no. |
| `last_buyer_name` | VarChar(150)? | Latest staff purchaser |
| `last_supplier_name` | VarChar(180)? | Latest supplier/vendor name |
| `last_supplier_contact` | VarChar(100)? | Latest supplier contact |
| `last_purchase_date` | Timestamptz? | Timestamp of latest purchase/restock |
- **Unique:** `(branch_id, sku)`
- **Indexes:** `(branch_id)`, `(branch_id, is_student_issuable)`

### `inventory_purchases` (`@@map("inventory_purchases")`, RLS enabled)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK → `branches` | Direct PostgreSQL FORCE RLS + `nkc_app` grants |
| `item_id` | UUID FK → `inventory_items` | Cascade delete |
| `invoice_number` | VarChar(120)? | Supplier invoice / PO bill number |
| `buyer_name` | VarChar(150)? | Staff buyer |
| `supplier_name` | VarChar(180)? | Vendor/supplier |
| `supplier_contact` | VarChar(100)? | Vendor contact |
| `purchase_date` | Timestamptz | Default now() |
| `quantity` | Int | Units purchased |
| `unit_cost` | Int | **Paise** |
| `total_amount` | Int | **Paise** (drives Total Purchased & Inventory Expense KPIs) |
| `payment_mode`, `payment_reference` | PaymentMethod? / VarChar(150)? | Settlement mode (`CASH` auto-syncs Cash Ledger) & global UTR ref |
| `remarks` | Text? | |
| `recorded_by_id` | UUID? FK → `users` | `SET NULL` |
| `created_at` | Timestamptz | |
- **Indexes:** `(branch_id, purchase_date)`, `(item_id, purchase_date)`, `(branch_id, invoice_number)`

### `admission_kit_items` (`@@map("admission_kit_items")`, RLS enabled)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK → `branches` | Direct PostgreSQL FORCE RLS + `nkc_app` grants |
| `parent_id` | UUID? FK → `admission_kit_items` | Self-referencing hierarchy (e.g. Modules → Physics → Sub-module) |
| `inventory_item_id` | UUID? FK → `inventory_items` | Nullable for folder/subject groups; linked SKU for stocked items |
| `name` | VarChar(255) | |
| `category` | AdmissionKitCategory | `BAG` `MODULE` `APPAREL` `ACCESSORY` `OTHER` |
| `subject_name` | VarChar(100)? | Subject tag for modules |
| `size` / `color` | VarChar? | Default apparel variants |
| `description` | Text? | |
| `unit_price` | Int | **Paise** (repeat-issue charge) |
| `is_included_free_on_admission` | Boolean | Default `true` (first-time allotment free) |
| `max_free_quantity` | Int | Default `1` |
| `sort_order` | Int | Default `0` |
| `is_active` | Boolean | Default `true` |
| `created_at`, `updated_at` | Timestamptz | |
- **Indexes:** `(branch_id, parent_id, sort_order)`, `(branch_id, category)`, `(inventory_item_id)`

### `inventory_issuances`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK → `branches` | Direct PostgreSQL RLS `tenant_isolation` + `nkc_app` grants |
| `item_id` | UUID FK → `inventory_items` | Cascade delete |
| `kit_item_id` | UUID? FK → `admission_kit_items` | Linked kit node (`SET NULL`) |
| `issue_type` | InventoryIssueType | `STUDENT_ISSUE`, `INTERNAL_USE`, `RESTOCK`, `ADJUSTMENT` |
| `student_id` | UUID FK → `students`? | Optional (`SET NULL`, populated on `STUDENT_ISSUE`) |
| `session_id` | UUID FK → `academic_sessions`? | Optional (`SET NULL`) |
| `quantity` | Int | |
| `is_paid` | Boolean | Default `false` |
| `unit_price` / `total_amount` | Int | **Paise** |
| `original_unit_price` | Int | **Paise** (standard price prior to any override) |
| `charged_unit_price` / `total_charged_amount` | Int | **Paise** (actual price charged/settled) |
| `is_admission_kit_issue` | Boolean | Default `false` |
| `was_previously_issued` | Boolean | Default `false` (repeat issue flag) |
| `is_super_admin_discounted` | Boolean | Default `false` |
| `super_admin_discount_remark` | VarChar(500)? | Override audit note (e.g. `Super Admin discounted price (₹500 → ₹300)`) |
| `settlement_status` | InventorySettlementStatus | `FREE_ADMISSION_KIT`, `CHARGED_TO_FEE_LEDGER`, `PAID_ON_ISSUE`, `SUPER_ADMIN_SETTLED` |
| `variant_size` / `variant_color` | VarChar? | Selected size/color for apparel |
| `admission_taken_by_id` / `admission_taken_by_name` | UUID? / VarChar? | Provenance of counselor/staff who admitted student |
| `issued_by_id` / `issued_by_name` | UUID FK → `users` / VarChar? | Staff issuing the item |
| `issued_at` | Timestamptz | |
| `recipient_note` | Text? | |
| `fee_installment_id` | UUID? Unique FK → `fee_installments` | Auto-linked billing installment (`SET NULL`) |
- **Indexes:** `(branch_id, issued_at)`, `(branch_id, student_id)`, `(branch_id, student_id, item_id)`, `(branch_id, settlement_status)`, `(item_id)`, `(kit_item_id)`, `(branch_id, issue_type)`

### `stock_transactions`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `item_id` | UUID FK → `inventory_items` | Cascade delete |
| `branch_id` | UUID FK | |
| `type` | StockTransactionType | `IN` or `OUT` |
| `quantity` | Int | |
| `remarks` | Text? | |
| `created_at` | Timestamptz | |

### `material_issues`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `item_id` | UUID FK → `inventory_items` | Cascade delete |
| `student_id` | UUID FK → `students` | |
| `issued_by_id` | UUID FK → `users` | |
| `branch_id` | UUID FK | |
| `quantity` | Int | |
| `remarks` | Text? | |
| `issued_at` | Timestamptz | |

### `maintenance_expenses`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK | |
| `room_id` | UUID FK → `rooms`? | Optional impacted facility room (`SET NULL`) |
| `title` | VarChar | |
| `category` | ExpenseCategory | 18 expense & facility categories |
| `custom_category`, `custom_label` | VarChar? | Custom label when `OTHER` is chosen |
| `priority` | MaintenancePriority | Default `MEDIUM` |
| `work_status` | MaintenanceWorkStatus | Default `COMPLETED` |
| `payment_status` | ExpensePaymentStatus | `UNPAID` / `PARTIAL` / `PAID` |
| `amount`, `paid_amount` | Int | **Paise** |
| `payment_mode` | PaymentMethod? | Required when `PARTIAL` or `PAID` |
| `payment_reference` | VarChar(120)? | UTR / cheque ref |
| `bank_account_id` | UUID? FK → `bank_accounts` | Reference bank account debited on payment |
| `bank_deducted_amount` | Int | **Paise** already debited (prevents double-deduction across partial/full updates) |
| `expense_date`, `paid_date` | Date / Timestamptz? | |
| `vendor_name`, `vendor_phone`, `invoice_number` | VarChar? | Vendor & bill metadata |
| `explanation`, `notes` | Text? | |
| `status` | ExpenseStatus | Default `PENDING` (`RESOLVED` when completed + paid) |
| `resolved_at` | Timestamptz? | |

### `institute_settings` (RLS enabled)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID Unique FK → `branches` | 1 row per branch |
| `display_name`, `tagline`, `support_email`, `support_phone`, `website`, `address`, `city`, `state`, `pincode` | VarChar/Text | Brand & contact info rendered on PDFs |
| `working_days` | Text[] | Active campus days (`MONDAY`–`SUNDAY`) |
| `opening_time`, `closing_time`, `attendance_cutoff_time` | VarChar(5) | `HH:MM` 24-hour times |
| `default_grace_period_days`, `low_stock_default_threshold` | Int | Operational defaults |
| `receipt_prefix`, `enrollment_prefix`, `currency_code` | VarChar | Numbering & currency defaults |

### `notifications`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK | |
| `recipient_id` | UUID | **Polymorphic — no FK enforced** (can be user, student, or guardian ID) |
| `recipient_type` | NotificationRecipientType | |
| `channel` | NotificationChannel | |
| `status` | NotificationStatus | |
| `title` | VarChar | |
| `body` | Text | |
| `metadata` | JsonB? | |

### `notification_templates`
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK | |
| `code` | VarChar | Template identifier |
| `channel` | NotificationChannel | |
| `body_template` | Text | Mustache-style `{{variable}}` |
- **Unique:** `(branch_id, code, channel)`

### `whatsapp_templates` (`@@map("whatsapp_templates")`, RLS enabled)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK → `branches` | Multi-tenant branch owner |
| `category` | WhatsappCategory | `ABSENT`, `EXAM_RESULT`, `FINE`, `COMPLAIN`, `FEE_DEFAULTER`, `PREVIOUS_FEE_DEFAULTER` |
| `title` | VarChar(150) | Human-readable label |
| `body` | Text | Mustache-style named template body (max 1024 chars) |
| `meta_template_name` | VarChar(120) | Versioned Meta template identifier (e.g., `nkc_absent_v1`) |
| `meta_language` | VarChar(20) | Default `'en'` |
| `variable_order` | JsonB | Default `[]` — compiled positional parameter order for Meta `{{1}}..{{N}}` |
| `meta_status` | WhatsappTemplateStatus | Default `DRAFT` (`APPROVED` in `MOCK`, `PENDING`/`REJECTED`/`APPROVED` in `CLOUD_API`) |
| `meta_rejection_note` | Text? | Optional Meta review rejection message |
| `version` | Int | Default `1`, increments on every template update/reset |
| `is_active` | Boolean | Default `true` |
| `updated_by_id` | UUID? FK → `users` | Last editor (`onDelete: SetNull`) |
| `created_at`, `updated_at` | Timestamptz | |
- **Unique:** `(branch_id, category)`

### `whatsapp_logs` (`@@map("whatsapp_logs")`, RLS enabled)
| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `branch_id` | UUID FK → `branches` | Multi-tenant branch owner |
| `batch_job_id` | UUID? | Groups bulk dispatch batch runs |
| `student_id` | UUID? FK → `students` | Target student (`onDelete: SetNull`) |
| `category` | WhatsappCategory | |
| `recipient_phone` | VarChar(30) | Normalized `91XXXXXXXXXX` Indian mobile number |
| `recipient_name` | VarChar(150)? | Parent/guardian display name |
| `template_name` | VarChar(120) | Meta template version used |
| `rendered_message` | Text | Final rendered WhatsApp alert text |
| `provider_mode` | WhatsappProviderMode | `MOCK` or `CLOUD_API` |
| `meta_message_id` | VarChar(150)? | UNIQUE (`mock_<jobId>` or Meta WAMID) |
| `status` | WhatsappDeliveryStatus | Default `QUEUED` (`QUEUED`, `SENT`, `DELIVERED`, `READ`, `FAILED`) |
| `error_message` | Text? | Failure reason if rejected or timed out |
| `sent_by_id` | UUID? FK → `users` | Dispatching user (`onDelete: SetNull`) |
| `sent_at`, `delivered_at`, `read_at` | Timestamptz? | Updated by worker / Meta `SECURITY DEFINER` webhook helper `update_whatsapp_log_status_by_meta_id` |
| `created_at` | Timestamptz | |
- **Indexes:** `(branch_id, category, created_at DESC)`, `(branch_id, student_id)`, `(branch_id, status, created_at DESC)`, `(branch_id, batch_job_id)`

---

## Materialized Views

> ⚠️ These are NOT created by Prisma migrations. Run `prisma/migrations/materialized_views.sql` manually via psql.

| View Name | Source Table | Group By | Output Columns |
|---|---|---|---|
| `mv_branch_financial_summary` | `payment_transactions` WHERE status=SUCCESS | `(branch_id, DATE_TRUNC('month', created_at))` | `total_transactions`, `total_collected` |
| `mv_academic_funnel` | `leads` | `(branch_id, source, status)` | `lead_count` |
| `mv_attendance_trends` | `attendance_records` | `(branch_id, batch_id, DATE_TRUNC('week', date))` | `total_records`, `present_count`, `absent_count` |

Each view has a **UNIQUE index** required for `REFRESH MATERIALIZED VIEW CONCURRENTLY`. The refresh cron (`EVERY_HOUR`) in `ReportsService` checks existence before refreshing and silently skips if views haven't been created yet.

---

## Migration History

| Migration | Notes |
|---|---|
| `prisma/migrations/0_init/` | Full initial schema — all tables |
| `prisma/migrations/202409031932_enable_rls/` | Legacy PascalCase RLS migration (superseded) |
| `prisma/migrations/20261020_enable_snake_case_rls/` | Corrective PostgreSQL RLS policies on 31 snake_case tables with multi-parent anti-stitching and fail-closed NULLIF casting |
| `prisma/migrations/20261201160800_add_composite_indexes/` | Additive branch-scoped and query-covering composite indexes across `students`, `enrollments`, `attendance_records`, `exams`, `fee_invoices`, `fee_installments`, `payment_transactions`, `leads`, `notices`, `notifications`, `timetable_sessions`, and `audit_logs` |
| `prisma/migrations/20261202121500_add_academic_sessions_and_mfa_enabled/` | Added `academic_sessions` table with PostgreSQL FORCE RLS (`tenant_isolation` + `nkc_app` grants), default `'2026-27'` current session backfill per branch, `users.mfa_enabled` (backfilled for active SuperAdmins), and nullable `course_id`/`session_id` FKs + indexes on `students`, `batches`, `enrollments`, `exams`, `fee_invoices`, `leads`, and `fee_structures` |
| `prisma/migrations/20261206150000_add_user_profile_fields_and_staff_roles/` | Added additive `users` profile columns (`name`, `phone`, `designation`) with backfill, idempotently seeded all 9 role rows + canonical resource permissions (`nkc_app` grants intact), and excluded `STUDENT` from ERP portal/staff workflows |
| `prisma/migrations/20261206190000_sprint2_student_exam_room_upgrades/` | Added `RoomType` enum + rich `rooms` metadata (`room_type`, `floor`, `building`, `facilities`, `description`, `is_active`), `students` personal/address/emergency columns (`category`, `nationality`, `city`, `state`, `pincode`, `emergency_contact_name`, `emergency_contact_phone`), `exam_results.is_absent` & `DOUBLE PRECISION` marks, and optional `room_id` FKs on `exams` and `maintenance_expenses` with `nkc_app` grants preserved |
| `prisma/migrations/20261207160000_sprint3_fee_inventory_idcard_upgrades/` | Extended `fee_structures` and `fee_installments` for tuition/hostel/mess breakdowns & percentage discounts, added `inventory_issuances` table with PostgreSQL FORCE RLS + `nkc_app` grants, and upgraded `inventory_items` & R2 ID Card metadata |
| `prisma/migrations/20261207180000_sprint4_employees_maintenance_settings_audit/` | Added `employees`, `employee_documents`, `institute_settings` tables + backfilled teachers to `employees`, extended `payroll_records` (`employee_id`), `maintenance_expenses` (vendor/payment/work status fields), `audit_logs` (`branch_id`, `module`, `summary`, `metadata`, `SECURITY` enum), enabled FORCE RLS + `nkc_app` grants, and seeded `employees`/`settings` permissions |
| `prisma/migrations/20261210123000_sprint_a_hostel_fines_carryover_permanent_logs/` | Added `student_hostel_stays` and `student_fines_complaints` tables (with FORCE RLS, `tenant_isolation` policies, and `nkc_app` grants), `fee_installments.session_id`, `audit_logs.student_id` + index `(branch_id, student_id, created_at)`, `WAIVED` / `FINE` / `NO_DUES_CERTIFICATE_GENERATED` enum values, and permanent retention `BEFORE DELETE` DB triggers on `leads` and `audit_logs` |
| `prisma/migrations/20261210150000_sprint_b_split_fees_bank_accounts_tuition_rebate_receipts/` | Added `branches.receipt_display_name`, `students.tuition_discount_percent/amount`, `fee_structures.admission_*_amount`, `fee_installments.{other_component,is_admission_fee}`, `receipt_sequences`, `bank_accounts`, `bank_account_transactions`, `fee_payment_splits`, expanded `receipts` & `payment_transactions` metadata, `bank_account_id` + `bank_deducted_amount` on `maintenance_expenses`/`payroll_records`, seeded 3 reference accounts + `bank_accounts` permissions, FORCE RLS + `nkc_app` grants |
| `prisma/migrations/20261210170000_sprint_c_inventory_purchases_admission_kits_overrides/` | Added `AdmissionKitCategory` & `InventorySettlementStatus` enums, `students.admitted_by_id`, `inventory_items` supplier/invoice/cost fields, `inventory_purchases` & hierarchical `admission_kit_items` tables (with FORCE RLS, `tenant_isolation` policies, and `nkc_app` grants), and extended `inventory_issuances` for kit linking, size/color variants, repeat tracking, issuer/admitted-by provenance, and `SUPER_ADMIN` price overrides |
| `prisma/migrations/20261210190000_sprint_d_exam_done_status/` | Added `ExamStatus.DONE` for past-date scheduled exam auto-transition and `AuditAction.EXAM_MARKS_CSV_UPLOADED` for bulk CSV exam marks commit audit entries |
| `prisma/migrations/20261213201500_add_whatsapp_templates_and_logs/` | Added `WhatsappCategory`, `WhatsappTemplateStatus`, `WhatsappDeliveryStatus`, `WhatsappProviderMode`, `AuditAction.WHATSAPP_DISPATCH`, `whatsapp_templates` & `whatsapp_logs` tables (FORCE RLS + `tenant_isolation` + `nkc_app` grants), `SECURITY DEFINER` function `update_whatsapp_log_status_by_meta_id(...)`, and seeded `'whatsapp'` role permissions |
| `prisma/migrations/20261215120000_sprint_d1_cash_ledger_utr_hostel_identifiers_rbac/` | Added `BranchAcademicLevel` (`JUNIOR`/`SENIOR`), `HostelRoomType` (`AC`/`NON_AC`), `Student.roll_number` / `has_laundry` / `hostel_room_type` / `academic_level`, `FeeStructure` `hostel_ac_fee` / `hostel_non_ac_fee` / `laundry_fee`, `Receipt` till-present-month dues columns, `Lead.{father_name,address,comments}`, `InventoryCategory.CLEANING_ITEMS` + `custom_category`/`custom_label`, `cash_transactions` (FORCE RLS + `nkc_app` grants), remapped reference bank accounts (`00025` Hostel & Mess, `00023` Tuition, `00017` Amenities), and granted `ACCOUNTANT` RBAC permissions for `/admission`, `/hr`, `/staff`, `/cash-ledger` |
| `prisma/migrations/materialized_views.sql` | **Manual SQL** — not a Prisma migration; must be run separately |

---

## Unused / Inconsistent Columns (Flagged)

| Column | Table | Issue |
|---|---|---|
| `reset_token_hash` | `users` | Never written — reset tokens live in Redis |
| `reset_token_expires` | `users` | Never written — see above |
