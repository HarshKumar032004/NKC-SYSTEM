import { z } from 'zod';

export const GENERAL_WHATSAPP_CATEGORIES = [
  'ABSENT',
  'EXAM_RESULT',
  'FINE',
  'COMPLAIN',
] as const;

export type GeneralWhatsappCategory = (typeof GENERAL_WHATSAPP_CATEGORIES)[number];

export const FEE_WHATSAPP_CATEGORIES = [
  'FEE_DEFAULTER',
  'PREVIOUS_FEE_DEFAULTER',
] as const;

export type FeeWhatsappCategory = (typeof FEE_WHATSAPP_CATEGORIES)[number];

export const ALL_WHATSAPP_CATEGORIES = [
  ...GENERAL_WHATSAPP_CATEGORIES,
  ...FEE_WHATSAPP_CATEGORIES,
] as const;

export type WhatsappCategory = (typeof ALL_WHATSAPP_CATEGORIES)[number];

export const WHATSAPP_TEMPLATE_STATUSES = [
  'DRAFT',
  'PENDING',
  'APPROVED',
  'REJECTED',
] as const;

export type WhatsappTemplateStatus = (typeof WHATSAPP_TEMPLATE_STATUSES)[number];

export const WHATSAPP_DELIVERY_STATUSES = [
  'QUEUED',
  'SENT',
  'DELIVERED',
  'READ',
  'FAILED',
] as const;

export type WhatsappDeliveryStatus = (typeof WHATSAPP_DELIVERY_STATUSES)[number];

export const WHATSAPP_PROVIDERS = ['MOCK', 'CLOUD_API'] as const;
export type WhatsappProviderMode = (typeof WHATSAPP_PROVIDERS)[number];

export const WHATSAPP_CONNECTION_STATUSES = [
  'CONNECTED',
  'MOCK_ACTIVE',
  'MISCONFIGURED',
  'ERROR',
] as const;
export type WhatsappConnectionStatus = (typeof WHATSAPP_CONNECTION_STATUSES)[number];

export const WHATSAPP_QUALITY_RATINGS = [
  'GREEN',
  'YELLOW',
  'RED',
  'UNKNOWN',
] as const;
export type WhatsappQualityRating = (typeof WHATSAPP_QUALITY_RATINGS)[number];

export interface WhatsappTemplateDefaultDefinition {
  category: WhatsappCategory;
  group: 'GENERAL' | 'FEE';
  label: string;
  description: string;
  defaultTitle: string;
  metaTemplateBaseName: string;
  allowedVariables: readonly string[];
  defaultBody: string;
  sampleValues: Record<string, string>;
}

export const WHATSAPP_TEMPLATE_DEFAULTS: Record<
  WhatsappCategory,
  WhatsappTemplateDefaultDefinition
> = {
  ABSENT: {
    category: 'ABSENT',
    group: 'GENERAL',
    label: 'Absent Alert',
    description: 'Notify parents when a student is marked absent for the day.',
    defaultTitle: 'Daily Attendance Absent Alert',
    metaTemplateBaseName: 'nkc_absent',
    allowedVariables: ['institute_name', 'student_name', 'batch_name', 'date'],
    defaultBody:
      'Dear Parent, {{student_name}} ({{batch_name}}) was marked absent on {{date}}. Please contact {{institute_name}} if this absence was unplanned.',
    sampleValues: {
      institute_name: 'NKC Institute',
      student_name: 'Aarav Sharma',
      batch_name: 'Class 12 - JEE',
      date: '13 Dec 2026',
    },
  },
  EXAM_RESULT: {
    category: 'EXAM_RESULT',
    group: 'GENERAL',
    label: 'Exam Result',
    description: 'Share published exam scores, percentage, and batch rank with parents.',
    defaultTitle: 'Exam Result Notification',
    metaTemplateBaseName: 'nkc_exam_result',
    allowedVariables: [
      'institute_name',
      'student_name',
      'exam_name',
      'marks_summary',
      'percentage',
      'rank',
    ],
    defaultBody:
      'Dear Parent, results for {{exam_name}} are out! {{student_name}} scored {{marks_summary}} ({{percentage}}%), securing Rank #{{rank}} at {{institute_name}}.',
    sampleValues: {
      institute_name: 'NKC Institute',
      student_name: 'Aarav Sharma',
      exam_name: 'Mid-Term Assessment',
      marks_summary: '264 / 300',
      percentage: '88.0',
      rank: '3',
    },
  },
  FINE: {
    category: 'FINE',
    group: 'GENERAL',
    label: 'Fine Notice',
    description: 'Notify parents when a penalty or disciplinary fine is levied.',
    defaultTitle: 'Disciplinary & Penalty Fine Notice',
    metaTemplateBaseName: 'nkc_fine',
    allowedVariables: [
      'institute_name',
      'student_name',
      'fine_amount',
      'fine_reason',
      'date',
    ],
    defaultBody:
      'Dear Parent, a fine of {{fine_amount}} has been recorded for {{student_name}} on {{date}} for: {{fine_reason}}. Kindly contact {{institute_name}} office for settlement.',
    sampleValues: {
      institute_name: 'NKC Institute',
      student_name: 'Aarav Sharma',
      fine_amount: '₹500',
      fine_reason: 'Laboratory equipment damage',
      date: '13 Dec 2026',
    },
  },
  COMPLAIN: {
    category: 'COMPLAIN',
    group: 'GENERAL',
    label: 'Complaint Notice',
    description: 'Inform parents about academic or disciplinary complaints requiring attention.',
    defaultTitle: 'Student Conduct & Academic Complaint',
    metaTemplateBaseName: 'nkc_complain',
    allowedVariables: [
      'institute_name',
      'student_name',
      'complaint_details',
      'date',
    ],
    defaultBody:
      'Dear Parent, {{institute_name}} wishes to bring a matter regarding {{student_name}} ({{date}}) to your attention: {{complaint_details}}. Please reach out to the faculty coordinator.',
    sampleValues: {
      institute_name: 'NKC Institute',
      student_name: 'Aarav Sharma',
      complaint_details: 'Repeated tardiness during morning sessions',
      date: '13 Dec 2026',
    },
  },
  FEE_DEFAULTER: {
    category: 'FEE_DEFAULTER',
    group: 'FEE',
    label: 'Fee Defaulter Reminder',
    description: 'Remind parents about pending or overdue current session fee installments.',
    defaultTitle: 'Current Fee Due Reminder',
    metaTemplateBaseName: 'nkc_fee_defaulter',
    allowedVariables: [
      'institute_name',
      'student_name',
      'due_amount',
      'due_date',
      'session_name',
    ],
    defaultBody:
      'Dear Parent, a fee installment of {{due_amount}} for {{student_name}} ({{session_name}}) is pending/overdue (due date: {{due_date}}). Kindly clear the dues at {{institute_name}} accounts office.',
    sampleValues: {
      institute_name: 'NKC Institute',
      student_name: 'Aarav Sharma',
      due_amount: '₹18,500',
      due_date: '05 Dec 2026',
      session_name: '2026-27',
    },
  },
  PREVIOUS_FEE_DEFAULTER: {
    category: 'PREVIOUS_FEE_DEFAULTER',
    group: 'FEE',
    label: 'Previous Session Defaulter',
    description: 'Remind parents about unpaid carryover balances from previous academic sessions.',
    defaultTitle: 'Previous Session Carryover Due Reminder',
    metaTemplateBaseName: 'nkc_previous_fee_defaulter',
    allowedVariables: [
      'institute_name',
      'student_name',
      'previous_session',
      'previous_due_amount',
      'total_due_amount',
    ],
    defaultBody:
      'Dear Parent, {{student_name}} has an unpaid carryover balance of {{previous_due_amount}} from {{previous_session}}, bringing total pending dues to {{total_due_amount}}. Please settle promptly with {{institute_name}}.',
    sampleValues: {
      institute_name: 'NKC Institute',
      student_name: 'Aarav Sharma',
      previous_session: '2025-26',
      previous_due_amount: '₹14,000',
      total_due_amount: '₹32,500',
    },
  },
};

export function isFeeWhatsappCategory(category: WhatsappCategory): category is FeeWhatsappCategory {
  return (FEE_WHATSAPP_CATEGORIES as readonly string[]).includes(category);
}

export function extractTemplateVariables(body: string): string[] {
  const matches = body.match(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g) ?? [];
  return matches.map((token) =>
    token.replace(/^\{\{\s*/, '').replace(/\s*\}\}$/, '').trim(),
  );
}

export function validateTemplateVariables(
  category: WhatsappCategory,
  body: string,
): {
  valid: boolean;
  invalidVars: string[];
  variables: string[];
} {
  const allowed = new Set(WHATSAPP_TEMPLATE_DEFAULTS[category].allowedVariables);
  const variables = extractTemplateVariables(body);
  const invalidVars = Array.from(new Set(variables.filter((v) => !allowed.has(v))));
  return {
    valid: invalidVars.length === 0,
    invalidVars,
    variables,
  };
}

export function renderWhatsappMessage(
  body: string,
  values: Record<string, string | number | null | undefined>,
): string {
  return body.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, rawKey: string) => {
    const key = rawKey.trim();
    const val = values[key];
    if (val === null || val === undefined || String(val).trim() === '') {
      return `{{${key}}}`;
    }
    return String(val);
  });
}

// ─── Zod Schemas ──────────────────────────────────────────────────────────────

export const WhatsappCategorySchema = z.enum(ALL_WHATSAPP_CATEGORIES);
export const GeneralWhatsappCategorySchema = z.enum(GENERAL_WHATSAPP_CATEGORIES);
export const FeeWhatsappCategorySchema = z.enum(FEE_WHATSAPP_CATEGORIES);
export const WhatsappTemplateStatusSchema = z.enum(WHATSAPP_TEMPLATE_STATUSES);
export const WhatsappDeliveryStatusSchema = z.enum(WHATSAPP_DELIVERY_STATUSES);

const optionalTrimmedString = (max: number) =>
  z.preprocess((v) => {
    if (v === null || v === undefined) return undefined;
    if (typeof v === 'string') {
      const trimmed = v.trim();
      return trimmed === '' ? undefined : trimmed;
    }
    return v;
  }, z.string().max(max).optional());

const optionalUuidString = z.preprocess((v) => {
  if (v === null || v === undefined) return undefined;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  return v;
}, z.string().uuid('Must be a valid UUID').optional());

export const UpdateWhatsappTemplateSchema = z.object({
  title: optionalTrimmedString(150).refine(
    (v) => v === undefined || v.length >= 2,
    'Title must be at least 2 characters',
  ),
  body: z
    .string()
    .trim()
    .min(10, 'Template message must be at least 10 characters')
    .max(1024, 'Template message cannot exceed 1024 characters'),
  metaLanguage: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .optional(),
  isActive: z.boolean().optional(),
  submitToMeta: z.boolean().optional(),
});

export type UpdateWhatsappTemplateInput = z.infer<typeof UpdateWhatsappTemplateSchema>;

export const WhatsappStudentOverrideSchema = z.object({
  fineAmountPaise: z.number().int().min(0).max(100_000_000).optional(),
  fineReason: optionalTrimmedString(240),
  complaintDetails: optionalTrimmedString(500),
  date: optionalTrimmedString(30),
  sessionName: optionalTrimmedString(60),
});

export type WhatsappStudentOverride = z.infer<typeof WhatsappStudentOverrideSchema>;

export const WhatsappDispatchContextSchema = z.object({
  date: optionalTrimmedString(30),
  batchId: optionalUuidString,
  examId: optionalUuidString,
  sessionId: optionalUuidString,
  fineAmountPaise: z.number().int().min(0).max(100_000_000).optional(),
  fineReason: optionalTrimmedString(240),
  complaintDetails: optionalTrimmedString(500),
  studentOverrides: z.record(z.string().uuid(), WhatsappStudentOverrideSchema).optional(),
});

export type WhatsappDispatchContext = z.infer<typeof WhatsappDispatchContextSchema>;

export const PreviewWhatsappSchema = z.object({
  category: WhatsappCategorySchema,
  studentIds: z
    .array(z.string().uuid('Each studentId must be a valid UUID'))
    .min(1, 'Select at least one student')
    .max(500, 'Cannot target more than 500 students in a single batch'),
  context: WhatsappDispatchContextSchema.optional(),
});

export type PreviewWhatsappInput = z.infer<typeof PreviewWhatsappSchema>;

export const DispatchWhatsappSchema = PreviewWhatsappSchema.extend({
  idempotencyKey: optionalTrimmedString(120),
});

export type DispatchWhatsappInput = z.infer<typeof DispatchWhatsappSchema>;

export const WhatsappLogQuerySchema = z.object({
  category: z.preprocess((v) => (v === '' || v === 'ALL' ? undefined : v), WhatsappCategorySchema.optional()),
  status: z.preprocess((v) => (v === '' || v === 'ALL' ? undefined : v), WhatsappDeliveryStatusSchema.optional()),
  startDate: optionalTrimmedString(30),
  endDate: optionalTrimmedString(30),
  search: optionalTrimmedString(120),
  studentId: optionalUuidString,
  batchJobId: optionalUuidString,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type WhatsappLogQueryInput = z.infer<typeof WhatsappLogQuerySchema>;

// ─── Response DTOs ────────────────────────────────────────────────────────────

export interface WhatsappTemplateDto {
  id: string;
  branchId: string;
  category: WhatsappCategory;
  group: 'GENERAL' | 'FEE';
  label: string;
  description: string;
  title: string;
  body: string;
  metaTemplateName: string;
  metaLanguage: string;
  variableOrder: string[];
  allowedVariables: readonly string[];
  sampleValues: Record<string, string>;
  metaStatus: WhatsappTemplateStatus;
  metaRejectionNote: string | null;
  version: number;
  isActive: boolean;
  updatedById: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsappPreviewRecipientDto {
  studentId: string;
  studentName: string;
  enrollmentNumber: string;
  batchName: string | null;
  recipientName: string;
  recipientRelation: string;
  rawPhone: string;
  normalizedPhone: string;
  renderedMessage: string;
  params: string[];
}

export interface WhatsappSkippedRecipientDto {
  studentId: string;
  studentName: string;
  enrollmentNumber: string;
  batchName: string | null;
  rawPhone: string | null;
  reason: string;
}

export interface WhatsappPreviewResponseDto {
  category: WhatsappCategory;
  providerMode: WhatsappProviderMode;
  template: WhatsappTemplateDto;
  totalSelected: number;
  validCount: number;
  skippedCount: number;
  validRecipients: WhatsappPreviewRecipientDto[];
  skippedRecipients: WhatsappSkippedRecipientDto[];
  firstPreview: WhatsappPreviewRecipientDto | null;
}

export interface WhatsappLogDto {
  id: string;
  branchId: string;
  batchJobId: string | null;
  studentId: string | null;
  studentName?: string | null;
  enrollmentNumber?: string | null;
  category: WhatsappCategory;
  recipientPhone: string;
  recipientName: string | null;
  templateName: string;
  renderedMessage: string;
  providerMode: WhatsappProviderMode;
  metaMessageId: string | null;
  status: WhatsappDeliveryStatus;
  errorMessage: string | null;
  sentById: string | null;
  sentByName?: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface WhatsappDispatchResponseDto {
  batchJobId: string;
  category: WhatsappCategory;
  providerMode: WhatsappProviderMode;
  totalSelected: number;
  queuedCount: number;
  skippedCount: number;
  skippedRecipients: WhatsappSkippedRecipientDto[];
  queuedLogIds: string[];
}

export interface WhatsappLogsListResponseDto {
  items: WhatsappLogDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  providerMode: WhatsappProviderMode;
  summary: {
    queued: number;
    sent: number;
    delivered: number;
    read: number;
    failed: number;
  };
}

export interface WhatsappCandidateBase {
  studentId: string;
  studentName: string;
  enrollmentNumber: string;
  batchId: string | null;
  batchName: string | null;
  parentName: string | null;
  parentRelation: string | null;
  rawPhone: string | null;
  normalizedPhone: string | null;
  hasValidPhone: boolean;
}

export interface WhatsappAbsentCandidateDto extends WhatsappCandidateBase {
  date: string;
  remarks: string | null;
}

export interface WhatsappExamResultCandidateDto extends WhatsappCandidateBase {
  examId: string;
  examName: string;
  marksObtained: number;
  maxMarks: number;
  marksSummary: string;
  percentage: string;
  rank: number;
  isAbsent: boolean;
}

export interface WhatsappFineComplaintCandidateDto extends WhatsappCandidateBase {
  recordId: string | null;
  type: 'FINE' | 'COMPLAINT';
  title: string;
  description: string;
  incidentDate: string;
  fineAmountPaise: number;
  status: string;
}

// ─── Settings Diagnostics & Usage Analytics ──────────────────────────────────

export const WHATSAPP_META_UTILITY_BASE_INR = 0.14;
export const WHATSAPP_META_GST_MULTIPLIER = 1.18;
export const WHATSAPP_QUEUE_RATE_LIMIT_PER_SEC = 15;

export const WhatsappSettingsStatusQuerySchema = z.object({
  refresh: z.preprocess((v) => {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') {
      const normalized = v.trim().toLowerCase();
      if (normalized === 'true' || normalized === '1') return true;
      if (normalized === 'false' || normalized === '0' || normalized === '') return false;
    }
    return v;
  }, z.boolean().default(false)),
});

export type WhatsappSettingsStatusQueryInput = z.infer<typeof WhatsappSettingsStatusQuerySchema>;

export const WhatsappUsageQuerySchema = z.object({
  month: z.preprocess(
    (v) => {
      if (v === null || v === undefined) return undefined;
      if (typeof v === 'string') {
        const trimmed = v.trim();
        return trimmed === '' ? undefined : trimmed;
      }
      return v;
    },
    z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must be in YYYY-MM format')
      .optional(),
  ),
});

export type WhatsappUsageQueryInput = z.infer<typeof WhatsappUsageQuerySchema>;

export interface WhatsappConnectionInfoDto {
  status: WhatsappConnectionStatus;
  displayPhoneNumber?: string;
  verifiedBusinessName?: string;
  qualityRating?: WhatsappQualityRating;
  messagingLimitTier?: string;
  maskedPhoneNumberId?: string;
  maskedWabaId?: string;
  lastCheckedAt: string;
  errorMessage?: string;
}

export interface WhatsappSettingsStatusResponse {
  providerMode: WhatsappProviderMode;
  connection: WhatsappConnectionInfoDto;
  envChecklist: {
    accessToken: boolean;
    phoneNumberId: boolean;
    wabaId: boolean;
    appSecret: boolean;
    verifyToken: boolean;
  };
  webhook: {
    callbackPath: '/api/v1/whatsapp/webhook';
    verifyTokenConfigured: boolean;
    signatureCheckEnabled: boolean;
    lastWebhookReceivedAt: string | null;
  };
  queue: {
    name: 'whatsapp-dispatch';
    waiting: number;
    active: number;
    completed: number;
    failed: number;
    delayed: number;
    rateLimitPerSec: number;
  };
  templateSummary: {
    total: number;
    approved: number;
    pending: number;
    rejected: number;
    draft: number;
  };
}

export interface WhatsappTestConnectionResponse {
  ok: boolean;
  latencyMs: number;
  providerMode: WhatsappProviderMode;
  connection: WhatsappConnectionInfoDto;
  error?: string;
}

export interface WhatsappSyncTemplatesResponse {
  ok: boolean;
  providerMode: WhatsappProviderMode;
  message: string;
  matchedCount: number;
  updatedCount: number;
  templateSummary: WhatsappSettingsStatusResponse['templateSummary'];
  templates: WhatsappTemplateDto[];
}

export interface WhatsappUsageCategoryItem {
  category: WhatsappCategory;
  total: number;
  delivered: number;
  failed: number;
}

export interface WhatsappUsageDailyPoint {
  date: string;
  sent: number;
  delivered: number;
  failed: number;
}

export interface WhatsappUsageStatsResponse {
  period: {
    month: string;
    startDate: string;
    endDate: string;
  };
  totals: {
    todaySent: number;
    monthTotal: number;
    queued: number;
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    deliveryRatePercent: number;
    readRatePercent: number;
    actualEstimatedCostInr: number;
    projectedCloudCostInr: number;
  };
  byCategory: WhatsappUsageCategoryItem[];
  dailySeries: WhatsappUsageDailyPoint[];
}

