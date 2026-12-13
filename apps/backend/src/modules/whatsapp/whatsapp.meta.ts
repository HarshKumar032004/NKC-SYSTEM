import * as crypto from 'crypto';
import {
  extractTemplateVariables,
  WHATSAPP_TEMPLATE_DEFAULTS,
  type WhatsappCategory,
} from '@nkc/shared-types';

export interface StudentGuardianLike {
  name?: string | null;
  relationship?: string | null;
  phone?: string | null;
  isPrimary?: boolean | null;
}

export interface StudentContactSource {
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  guardians?: StudentGuardianLike[] | null;
}

export interface ResolvedParentContact {
  recipientName: string;
  recipientRelation: string;
  rawPhone: string | null;
  normalizedPhone: string | null;
  skipReason: string | null;
}

/**
 * Normalizes Indian phone numbers cleanly for WhatsApp Cloud API (`919876543210`).
 * - Strips all non-digit characters.
 * - Drops a single leading '0' when formatted as an 11-digit national number (`09876543210`).
 * - Prefixes `91` for valid 10-digit Indian mobile numbers (`[6-9]\d{9}`).
 * - Accepts canonical 12-digit `91[6-9]\d{9}` numbers.
 * - Returns `null` if invalid.
 */
export function normalizeIndianPhone(rawPhone?: string | null): string | null {
  if (!rawPhone || typeof rawPhone !== 'string') {
    return null;
  }

  let digits = rawPhone.replace(/\D/g, '');
  if (!digits) {
    return null;
  }

  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`;
  }

  if (digits.length === 12 && /^91[6-9]\d{9}$/.test(digits)) {
    return digits;
  }

  return null;
}

/**
 * Resolves a student's parent contact with priority:
 * Father -> Mother -> Primary/Other Guardian -> Emergency Contact -> Student Phone.
 */
export function resolveStudentParentContact(
  student: StudentContactSource,
): ResolvedParentContact {
  const guardians = Array.isArray(student.guardians) ? student.guardians : [];
  const father = guardians.filter((g) => /father/i.test(g.relationship ?? ''));
  const mother = guardians.filter((g) => /mother/i.test(g.relationship ?? ''));
  const primaryOthers = guardians.filter(
    (g) =>
      !/father/i.test(g.relationship ?? '') &&
      !/mother/i.test(g.relationship ?? '') &&
      Boolean(g.isPrimary),
  );
  const remainingOthers = guardians.filter(
    (g) =>
      !/father/i.test(g.relationship ?? '') &&
      !/mother/i.test(g.relationship ?? '') &&
      !g.isPrimary,
  );

  const candidates: Array<{ name: string; relation: string; phone?: string | null }> = [
    ...father.map((g) => ({
      name: g.name?.trim() || 'Father',
      relation: g.relationship?.trim() || 'Father',
      phone: g.phone,
    })),
    ...mother.map((g) => ({
      name: g.name?.trim() || 'Mother',
      relation: g.relationship?.trim() || 'Mother',
      phone: g.phone,
    })),
    ...primaryOthers.map((g) => ({
      name: g.name?.trim() || 'Guardian',
      relation: g.relationship?.trim() || 'Guardian',
      phone: g.phone,
    })),
    ...remainingOthers.map((g) => ({
      name: g.name?.trim() || 'Guardian',
      relation: g.relationship?.trim() || 'Guardian',
      phone: g.phone,
    })),
    ...(student.emergencyContactPhone
      ? [
          {
            name: student.emergencyContactName?.trim() || 'Emergency Contact',
            relation: 'Emergency Contact',
            phone: student.emergencyContactPhone,
          },
        ]
      : []),
    ...(student.phone
      ? [
          {
            name: `${student.firstName ?? ''} ${student.lastName ?? ''}`.trim() || 'Parent/Guardian',
            relation: 'Primary Phone',
            phone: student.phone,
          },
        ]
      : []),
  ];

  let firstNonEmptyRaw: { name: string; relation: string; rawPhone: string } | null = null;

  for (const candidate of candidates) {
    const raw = typeof candidate.phone === 'string' ? candidate.phone.trim() : '';
    if (!raw) continue;
    if (!firstNonEmptyRaw) {
      firstNonEmptyRaw = {
        name: candidate.name,
        relation: candidate.relation,
        rawPhone: raw,
      };
    }
    const normalized = normalizeIndianPhone(raw);
    if (normalized) {
      return {
        recipientName: candidate.name,
        recipientRelation: candidate.relation,
        rawPhone: raw,
        normalizedPhone: normalized,
        skipReason: null,
      };
    }
  }

  if (firstNonEmptyRaw) {
    return {
      recipientName: firstNonEmptyRaw.name,
      recipientRelation: firstNonEmptyRaw.relation,
      rawPhone: firstNonEmptyRaw.rawPhone,
      normalizedPhone: null,
      skipReason: `Invalid Indian mobile number (${firstNonEmptyRaw.rawPhone})`,
    };
  }

  return {
    recipientName: 'Parent/Guardian',
    recipientRelation: 'None',
    rawPhone: null,
    normalizedPhone: null,
    skipReason: 'Missing parent/guardian phone number',
  };
}

/**
 * Compiles `{{variable_name}}` template placeholders into sequential Meta Cloud API
 * positional parameters (`{{1}}`, `{{2}}`, ...) preserving exact call order.
 */
export function compileTemplateForMeta(body: string): {
  metaBody: string;
  variableOrder: string[];
} {
  const variableOrder: string[] = [];
  let index = 0;

  const metaBody = body.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, rawVar: string) => {
    index += 1;
    variableOrder.push(rawVar.trim());
    return `{{${index}}}`;
  });

  return { metaBody, variableOrder };
}

/**
 * Sanitizes a Meta WhatsApp template parameter: strips control whitespace (\r, \n, \t),
 * collapses consecutive spaces, trims, caps at 250 chars, and ensures non-empty fallback.
 */
export function sanitizeMetaParam(value: unknown): string {
  if (value === null || value === undefined) {
    return '-';
  }
  const cleaned = String(value)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleaned) {
    return '-';
  }
  return cleaned.length > 250 ? `${cleaned.slice(0, 247)}...` : cleaned;
}

/**
 * Reconstructs ordered Meta parameters from a persisted renderedMessage + template body
 * for reliable log retries without mutating historical rendered text.
 */
export function extractParamsForRetry(
  templateBody: string,
  variableOrder: string[],
  renderedMessage: string,
): string[] {
  if (!variableOrder.length) {
    return [];
  }

  const escapeRegex = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = templateBody.split(/\{\{\s*[a-zA-Z0-9_]+\s*\}\}/g);
  if (parts.length - 1 === variableOrder.length) {
    const patternStr = parts.map((p) => escapeRegex(p)).join('([\\s\\S]*?)');
    const regex = new RegExp(`^${patternStr}$`);
    const match = regex.exec(renderedMessage);
    if (match) {
      return variableOrder.map((_, idx) => sanitizeMetaParam(match[idx + 1]));
    }
  }

  return variableOrder.map(() => sanitizeMetaParam(renderedMessage));
}

export function formatRupeesFromPaise(paise: number): string {
  const safePaise = Math.max(0, Math.round(Number(paise) || 0));
  const rupees = safePaise / 100;
  const hasFraction = safePaise % 100 !== 0;
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  })}`;
}

export function formatDisplayDateIst(dateInput: Date | string): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    return String(dateInput);
  }
  return date.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function verifyMetaWebhookSignature(
  rawBody: Buffer | string | undefined,
  signatureHeader: string | undefined,
  appSecret: string | undefined,
): boolean {
  if (!rawBody || !signatureHeader || !appSecret) {
    return false;
  }

  const trimmedSig = signatureHeader.trim();
  if (!trimmedSig.startsWith('sha256=')) {
    return false;
  }

  const providedHex = trimmedSig.slice('sha256='.length).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(providedHex)) {
    return false;
  }

  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody)
    .digest('hex')
    .toLowerCase();

  const providedBuf = Buffer.from(providedHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export class MetaApiError extends Error {
  readonly httpStatus: number;
  readonly isRetryable: boolean;
  readonly metaCode?: number;

  constructor(
    message: string,
    opts: { httpStatus: number; isRetryable: boolean; metaCode?: number },
  ) {
    super(message);
    this.name = 'MetaApiError';
    this.httpStatus = opts.httpStatus;
    this.isRetryable = opts.isRetryable;
    this.metaCode = opts.metaCode;
  }
}

export interface SubmitMetaTemplateParams {
  wabaId: string;
  accessToken: string;
  category: WhatsappCategory;
  metaTemplateName: string;
  metaLanguage: string;
  body: string;
}

export async function submitMetaTemplate(
  params: SubmitMetaTemplateParams,
): Promise<{ metaTemplateId: string; status: string }> {
  const { metaBody, variableOrder } = compileTemplateForMeta(params.body);
  const sampleMap = WHATSAPP_TEMPLATE_DEFAULTS[params.category].sampleValues;

  const bodyComponent: Record<string, unknown> = {
    type: 'BODY',
    text: metaBody,
  };

  if (variableOrder.length > 0) {
    bodyComponent.example = {
      body_text: [
        variableOrder.map((varName) => sanitizeMetaParam(sampleMap[varName] ?? varName)),
      ],
    };
  }

  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(params.wabaId)}/message_templates`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: params.metaTemplateName,
        language: params.metaLanguage || 'en',
        category: 'UTILITY',
        components: [bodyComponent],
      }),
      signal: AbortSignal.timeout(12000),
    });
  } catch (err: any) {
    throw new MetaApiError(
      `Meta Graph API request timed out or failed: ${err?.message || 'Network error'}`,
      { httpStatus: 504, isRetryable: true },
    );
  }

  const json = (await response.json().catch(() => ({}))) as Record<string, any>;
  if (!response.ok) {
    const errObj = json?.error ?? {};
    const msg =
      errObj.error_user_msg ||
      errObj.message ||
      `Meta API returned HTTP ${response.status}`;
    throw new MetaApiError(msg, {
      httpStatus: response.status,
      isRetryable: response.status === 429 || response.status >= 500,
      metaCode: typeof errObj.code === 'number' ? errObj.code : undefined,
    });
  }

  return {
    metaTemplateId: String(json?.id ?? params.metaTemplateName),
    status: String(json?.status ?? 'PENDING').toUpperCase(),
  };
}

export interface SendMetaTemplateMessageParams {
  phoneNumberId: string;
  accessToken: string;
  toPhone: string;
  metaTemplateName: string;
  metaLanguage: string;
  bodyParams: string[];
}

export async function sendMetaTemplateMessage(
  params: SendMetaTemplateMessageParams,
): Promise<{ metaMessageId: string }> {
  const sanitizedParams = params.bodyParams.map((p) => sanitizeMetaParam(p));
  const templateObj: Record<string, unknown> = {
    name: params.metaTemplateName,
    language: { code: params.metaLanguage || 'en' },
  };

  if (sanitizedParams.length > 0) {
    templateObj.components = [
      {
        type: 'body',
        parameters: sanitizedParams.map((text) => ({
          type: 'text',
          text,
        })),
      },
    ];
  }

  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(params.phoneNumberId)}/messages`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: params.toPhone,
        type: 'template',
        template: templateObj,
      }),
      signal: AbortSignal.timeout(12000),
    });
  } catch (err: any) {
    throw new MetaApiError(
      `Meta Graph API send failed: ${err?.message || 'Network timeout'}`,
      { httpStatus: 504, isRetryable: true },
    );
  }

  const json = (await response.json().catch(() => ({}))) as Record<string, any>;
  if (!response.ok) {
    const errObj = json?.error ?? {};
    const msg =
      errObj.error_data?.details ||
      errObj.error_user_msg ||
      errObj.message ||
      `Meta Graph API rejected message (HTTP ${response.status})`;
    throw new MetaApiError(msg, {
      httpStatus: response.status,
      isRetryable: response.status === 429 || response.status >= 500,
      metaCode: typeof errObj.code === 'number' ? errObj.code : undefined,
    });
  }

  const metaMessageId = json?.messages?.[0]?.id;
  if (!metaMessageId || typeof metaMessageId !== 'string') {
    throw new MetaApiError('Meta Graph API response missing messages[0].id', {
      httpStatus: 502,
      isRetryable: true,
    });
  }

  return { metaMessageId };
}

export function extractTemplateVarNames(body: string): string[] {
  return extractTemplateVariables(body);
}
