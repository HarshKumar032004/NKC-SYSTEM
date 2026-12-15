import { AuditAction } from '@prisma/client';

const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'currentpassword',
  'newpassword',
  'confirmpassword',
  'temporarypassword',
  'mfasecret',
  'mfapendingsecret',
  'backupcodes',
  'refreshtoken',
  'accesstoken',
  'resettoken',
  'resettokenhash',
  'secret',
  'token',
  'authorization',
  'cookie',
  'totp',
  'code',
]);

const PARTIAL_MASK_KEYS = new Set(['bankaccountno', 'pannumber']);

export function sanitizeAuditPayload(
  value: unknown,
  depth = 0,
): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 4) return '[Truncated]';

  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return '[Binary Buffer]';
  }

  if (typeof value === 'string') {
    return value.length > 300 ? `${value.slice(0, 297)}...` : value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeAuditPayload(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 35);
    for (const [key, rawVal] of entries) {
      const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (REDACTED_KEYS.has(normalized)) {
        out[key] = '[REDACTED]';
        continue;
      }
      if (PARTIAL_MASK_KEYS.has(normalized) && typeof rawVal === 'string') {
        const clean = rawVal.trim();
        out[key] = clean.length > 4 ? `****${clean.slice(-4)}` : '****';
        continue;
      }
      out[key] = sanitizeAuditPayload(rawVal, depth + 1);
    }
    return out;
  }

  return String(value);
}

export function maskEmailForAudit(email?: string | null): string {
  if (!email) return 'unknown user';
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const visible = local.length > 2 ? `${local.slice(0, 2)}***` : `${local.charAt(0)}***`;
  return `${visible}@${domain}`;
}

export interface RouteAuditClassification {
  skip: boolean;
  module: string;
  entity: string;
  action: AuditAction;
  summary: string;
}

const SKIP_PATHS = [
  '/auth/refresh',
  '/auth/csrf',
  '/health',
  '/students/check-aadhar',
  '/whatsapp/webhook',
  '/whatsapp/preview',
  '/whatsapp/settings/test-connection',
];

// Routes whose services already emit explicit transactional audit_logs rows
const HANDLED_EXPLICITLY: Array<{ method: string; regex: RegExp }> = [
  { method: 'POST', regex: /^\/students\/?$/i },
  { method: 'PATCH', regex: /^\/students\/[^/]+\/?$/i },
  { method: 'POST', regex: /^\/students\/[^/]+\/transfer-batch\/?$/i },
  { method: 'PATCH', regex: /^\/students\/[^/]+\/status\/?$/i },
  { method: 'POST', regex: /^\/students\/[^/]+\/hostel-history\/check-in\/?$/i },
  { method: 'PATCH', regex: /^\/students\/[^/]+\/hostel-history\/[^/]+(?:\/leave)?\/?$/i },
  { method: 'POST', regex: /^\/students\/[^/]+\/fines-complaints\/?$/i },
  { method: 'PATCH', regex: /^\/students\/[^/]+\/fines-complaints\/[^/]+\/?$/i },
  { method: 'POST', regex: /^\/fees\/student\/[^/]+\/installments\/[^/]+\/pay\/?$/i },
  { method: 'POST', regex: /^\/fees\/collect-unified\/?$/i },
  { method: 'PATCH', regex: /^\/fees\/receipts\/[^/]+\/number\/?$/i },
  { method: 'POST', regex: /^\/fees\/assign-plan\/?$/i },
  { method: 'PATCH', regex: /^\/bank-accounts\/[^/]+\/balance\/?$/i },
  { method: 'POST', regex: /^\/cash-ledger\/?$/i },
  { method: 'PATCH', regex: /^\/cash-ledger\/[^/]+\/?$/i },
  { method: 'POST', regex: /^\/operations\/inventory\/[^/]+\/issue\/?$/i },
  { method: 'POST', regex: /^\/operations\/inventory\/issue-kit\/?$/i },
  { method: 'POST', regex: /^\/exams\/[^/]+\/marks\/upload-csv\/?$/i },
  { method: 'POST', regex: /^\/admissions\/leads\/[^/]+\/convert\/?$/i },
  { method: 'POST', regex: /^\/whatsapp\/dispatch\/?$/i },
  { method: 'POST', regex: /^\/users\/?$/i },
  { method: 'POST', regex: /^\/hr\/teachers\/?$/i },
  { method: 'POST', regex: /^\/auth\/mfa\/disable\/?$/i },
];

export interface AuditFieldChangeItem {
  field: string;
  label: string;
  before: unknown;
  after: unknown;
}

export function buildAuditFieldChanges(
  oldRecord: Record<string, unknown> | null | undefined,
  newRecord: Record<string, unknown> | null | undefined,
  trackedFields: Array<{ key: string; label: string }>,
): AuditFieldChangeItem[] {
  if (!oldRecord || !newRecord) return [];
  const normalizeVal = (val: unknown): string => {
    if (val === undefined || val === null) return '';
    if (val instanceof Date) return val.toISOString();
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
  };

  const changes: AuditFieldChangeItem[] = [];
  for (const { key, label } of trackedFields) {
    const before = oldRecord[key] ?? null;
    const after = newRecord[key] ?? null;
    if (normalizeVal(before) !== normalizeVal(after)) {
      changes.push({
        field: key,
        label,
        before: before instanceof Date ? before.toISOString().slice(0, 10) : before,
        after: after instanceof Date ? after.toISOString().slice(0, 10) : after,
      });
    }
  }
  return changes;
}

function stripApiPrefix(urlPath: string): string {
  const clean = urlPath.split('?')[0] || '/';
  return clean.replace(/^\/api\/v\d+/i, '') || '/';
}

function formatRupeesLabel(paise?: unknown): string | null {
  const n = Number(paise);
  if (!Number.isFinite(n) || n <= 0) return null;
  return `₹${(n / 100).toLocaleString('en-IN')}`;
}

export function classifyHttpAuditEvent(
  method: string,
  urlPath: string,
  body?: Record<string, unknown>,
  response?: Record<string, unknown>,
): RouteAuditClassification {
  const path = stripApiPrefix(urlPath);
  const upperMethod = method.toUpperCase();

  if (
    !['POST', 'PUT', 'PATCH', 'DELETE'].includes(upperMethod) ||
    SKIP_PATHS.some((prefix) => path.startsWith(prefix)) ||
    HANDLED_EXPLICITLY.some((item) => item.method === upperMethod && item.regex.test(path))
  ) {
    return {
      skip: true,
      module: 'SYSTEM',
      entity: 'System',
      action: AuditAction.UPDATE,
      summary: '',
    };
  }

  let action: AuditAction =
    upperMethod === 'POST'
      ? AuditAction.CREATE
      : upperMethod === 'DELETE'
        ? AuditAction.DELETE
        : AuditAction.UPDATE;

  let module = 'OPERATIONS';
  let entity = 'Record';
  let summary = `${upperMethod} ${path}`;

  if (path.startsWith('/auth')) {
    module = 'AUTH';
    entity = 'AuthSession';
    if (path.includes('login')) {
      action = AuditAction.LOGIN;
      const emailHint = typeof body?.email === 'string' ? maskEmailForAudit(body.email) : 'staff account';
      summary = `Signed in (${emailHint})`;
    } else if (path.includes('logout')) {
      action = AuditAction.LOGOUT;
      summary = 'Signed out of session';
    } else if (path.includes('password')) {
      action = AuditAction.PASSWORD_CHANGE;
      summary = 'Updated account password';
    } else if (path.includes('mfa')) {
      action = AuditAction.SECURITY;
      summary = `Security action on MFA (${path.split('/').pop() || 'mfa'})`;
    }
  } else if (path.startsWith('/branches')) {
    module = 'BRANCHES';
    entity = 'Branch';
    const branchLabel = (response?.name || body?.name || body?.code || 'branch') as string;
    summary =
      upperMethod === 'POST'
        ? `Created branch "${branchLabel}"`
        : upperMethod === 'DELETE'
          ? `Deactivated branch "${branchLabel}"`
          : `Updated branch details (${branchLabel})`;
  } else if (path.startsWith('/users')) {
    module = 'STAFF';
    entity = 'User';
    const userLabel = (response?.email || body?.email || response?.name || body?.name || 'staff member') as string;
    if (path.includes('/status')) {
      summary = `Updated active status for ${userLabel}`;
    } else {
      summary =
        upperMethod === 'POST'
          ? `Created staff account (${userLabel})`
          : `Updated staff profile/permissions (${userLabel})`;
    }
  } else if (path.startsWith('/employees')) {
    module = 'EMPLOYEES';
    entity = path.includes('/documents') || path.includes('upload') ? 'EmployeeDocument' : 'Employee';
    const empName =
      response?.firstName && response?.lastName
        ? `${response.firstName} ${response.lastName}`
        : body?.firstName
          ? `${body.firstName} ${body.lastName || ''}`.trim()
          : (body?.title as string) || 'employee';
    if (path.includes('upload-intent')) {
      return { skip: true, module, entity, action, summary: '' };
    }
    summary =
      upperMethod === 'POST'
        ? path.includes('/documents')
          ? `Uploaded document "${body?.documentType || body?.title || 'file'}" for employee`
          : `Added employee "${empName}"`
        : upperMethod === 'DELETE'
          ? 'Removed employee document or deactivated employee'
          : `Updated employee record (${empName})`;
  } else if (path.startsWith('/hr')) {
    module = 'HR';
    if (path.includes('/payroll')) {
      entity = 'PayrollRecord';
      if (path.includes('generate')) {
        action = AuditAction.CREATE;
        summary = `Generated payroll run for ${body?.month ?? ''}/${body?.year ?? ''}`;
      } else {
        action = body?.status === 'PAID' ? AuditAction.PAYMENT : AuditAction.UPDATE;
        summary =
          body?.status === 'PAID'
            ? 'Marked payroll payout as PAID'
            : 'Updated payroll bonus/deductions or status';
      }
    } else {
      entity = 'TeacherProfile';
      const nameLabel = (response?.name || body?.name || 'teacher') as string;
      summary =
        upperMethod === 'POST'
          ? `Added teacher "${nameLabel}" in HR`
          : `Updated teacher HR profile (${nameLabel})`;
    }
  } else if (path.startsWith('/maintenance')) {
    module = 'MAINTENANCE';
    entity = 'MaintenanceExpense';
    const titleLabel = (response?.title || body?.title || 'maintenance expense') as string;
    const amtLabel = formatRupeesLabel(body?.amount ?? response?.amount);
    if (path.includes('mark-paid') || path.includes('/payment')) {
      action = AuditAction.PAYMENT;
      summary = `Recorded maintenance payment${amtLabel ? ` (${amtLabel})` : ''} for "${titleLabel}"`;
    } else if (path.includes('resolve')) {
      summary = `Marked maintenance task "${titleLabel}" as Resolved`;
    } else {
      summary =
        upperMethod === 'POST'
          ? `Logged maintenance expense "${titleLabel}"${amtLabel ? ` (${amtLabel})` : ''}`
          : `Updated maintenance expense "${titleLabel}"`;
    }
  } else if (path.startsWith('/settings')) {
    module = 'SETTINGS';
    entity = 'InstituteSettings';
    summary = `Updated institute operational settings${body?.displayName ? ` (${body.displayName})` : ''}`;
  } else if (path.startsWith('/fees')) {
    module = 'FEES';
    if (path.includes('structures')) {
      entity = 'FeeStructure';
      summary =
        upperMethod === 'POST'
          ? `Created fee structure "${body?.name || response?.name || 'Template'}"`
          : `Updated fee structure "${body?.name || response?.name || 'Template'}"`;
    } else if (path.includes('assign-plan')) {
      entity = 'FeeInstallment';
      summary = `Assigned fee plan (${response?.installmentsCreated ?? ''} installments)`;
    }
  } else if (path.startsWith('/admissions')) {
    module = 'ADMISSIONS';
    entity = 'Lead';
    const leadName = (response?.name || body?.name || 'prospective student') as string;
    if (path.includes('follow-up')) {
      summary = 'Recorded admission lead follow-up note';
    } else if (upperMethod === 'POST') {
      summary = `Created admission lead (${leadName})`;
    } else {
      summary = `Updated admission lead (${body?.status || leadName})`;
    }
  } else if (path.startsWith('/students')) {
    module = 'STUDENTS';
    entity = 'Student';
    if (path.includes('upload-intent')) {
      return { skip: true, module, entity, action, summary: '' };
    }
    if (path.includes('/documents/confirm')) {
      entity = 'Document';
      summary = `Uploaded student document (${body?.documentType || 'File'})`;
    } else if (upperMethod === 'DELETE') {
      summary = 'Soft-deleted student record';
    }
  } else if (path.startsWith('/exams')) {
    module = 'EXAMS';
    entity = 'Exam';
    if (path.includes('marks') || path.includes('results')) {
      summary = 'Saved/updated student exam marks';
    } else if (path.includes('publish')) {
      summary = 'Published exam results';
    } else {
      summary =
        upperMethod === 'POST'
          ? `Scheduled exam "${body?.name || response?.name || 'Exam'}"`
          : 'Updated exam configuration';
    }
  } else if (path.startsWith('/attendance')) {
    module = 'ACADEMICS';
    entity = 'AttendanceRecord';
    summary = path.includes('bulk')
      ? 'Recorded batch attendance sheet'
      : 'Updated attendance record';
  } else if (path.startsWith('/timetable')) {
    module = 'ACADEMICS';
    entity = 'TimetableSession';
    summary =
      upperMethod === 'POST'
        ? 'Scheduled timetable class slot'
        : upperMethod === 'DELETE'
          ? 'Removed timetable class slot'
          : 'Updated timetable class slot';
  } else if (path.startsWith('/operations/inventory')) {
    module = 'INVENTORY';
    entity = path.includes('/admission-kits') ? 'AdmissionKitItem' : 'InventoryItem';
    if (path.includes('/admission-kits')) {
      const kitLabel = (response?.name || body?.name || 'admission kit item') as string;
      summary =
        upperMethod === 'POST'
          ? `Added admission kit item "${kitLabel}"`
          : `Updated admission kit item "${kitLabel}"`;
    } else if (path.includes('/issue')) {
      action = AuditAction.ISSUE;
      const qty = body?.quantity ?? '';
      summary = `Issued inventory stock (Qty: ${qty}, Mode: ${body?.issueType || 'STUDENT_ISSUE'})`;
    } else if (path.includes('/restock') || path.includes('/stock')) {
      summary = `Replenished inventory stock (+${body?.quantity ?? ''})`;
    } else {
      const itemLabel = (response?.name || body?.name || 'item') as string;
      summary =
        upperMethod === 'POST'
          ? `Added inventory catalog item "${itemLabel}"`
          : `Updated inventory item "${itemLabel}"`;
    }
  } else if (path.startsWith('/operations/id-cards/bulk')) {
    module = 'INVENTORY';
    entity = 'StudentIdCard';
    action = AuditAction.EXPORT;
    summary = 'Generated bulk Student ID card PDF sheet';
  } else if (path.startsWith('/operations')) {
    module = 'ACADEMICS';
    entity = path.includes('session') ? 'AcademicSession' : path.includes('room') ? 'Room' : 'Batch';
    const label = (response?.name || body?.name || entity) as string;
    summary =
      upperMethod === 'POST'
        ? `Created ${entity.toLowerCase()} "${label}"`
        : upperMethod === 'DELETE'
          ? `Archived ${entity.toLowerCase()}`
          : `Updated ${entity.toLowerCase()} "${label}"`;
  } else if (path.startsWith('/whatsapp')) {
    module = 'WHATSAPP';
    if (path.includes('/settings/sync-templates')) {
      entity = 'WhatsappTemplate';
      summary = 'Synced WhatsApp template approval statuses from Meta';
    } else if (path.includes('/templates')) {
      entity = 'WhatsappTemplate';
      summary = path.includes('/reset')
        ? `Reset WhatsApp template "${body?.category || response?.category || 'default'}" to default`
        : `Updated WhatsApp template "${response?.title || body?.title || 'template'}"`;
    } else if (path.includes('/retry')) {
      entity = 'WhatsappLog';
      action = AuditAction.WHATSAPP_DISPATCH;
      summary = 'Re-queued failed WhatsApp alert message for retry';
    }
  } else if (path.startsWith('/reports/export')) {
    module = 'OPERATIONS';
    entity = 'Report';
    action = AuditAction.EXPORT;
    summary = `Triggered data export (${body?.type || 'CSV'})`;
  }

  return {
    skip: false,
    module,
    entity,
    action,
    summary,
  };
}
