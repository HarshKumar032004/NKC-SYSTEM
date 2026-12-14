export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export const PASSWORD_UPPERCASE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const PASSWORD_LOWERCASE_CHARS = 'abcdefghjkmnpqrstuvwxyz';
export const PASSWORD_DIGIT_CHARS = '23456789';
export const PASSWORD_SYMBOL_CHARS = '@#$!%&*?';
const ALL_PASSWORD_CHARS =
  PASSWORD_UPPERCASE_CHARS +
  PASSWORD_LOWERCASE_CHARS +
  PASSWORD_DIGIT_CHARS +
  PASSWORD_SYMBOL_CHARS;

export type StaffPasswordGeneratorMode = 'RANDOM' | 'EMAIL_REFERENCE';

export interface GenerateStaffPasswordOptions {
  mode?: StaffPasswordGeneratorMode;
  email?: string;
  length?: number;
}

export interface PasswordRuleResult {
  id: 'length' | 'upper' | 'lower' | 'number' | 'symbol' | 'noSpaces';
  label: string;
  met: boolean;
}

export interface PasswordStrengthEvaluation {
  minLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
  noWhitespace: boolean;
  isValid: boolean;
  score: number;
  rules: PasswordRuleResult[];
}

export interface CredentialEmailDeliveryResult {
  attempted: boolean;
  sent: boolean;
  recipient: string;
  errorMessage?: string;
}

interface WebCryptoLike {
  getRandomValues<T extends ArrayBufferView>(array: T): T;
}

function getCryptoApi(): WebCryptoLike {
  const cryptoObj = (globalThis as { crypto?: WebCryptoLike }).crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Cryptographically secure random generator is unavailable in this runtime.');
  }
  return cryptoObj;
}

/**
 * Unbiased cryptographically secure integer in `[0, maxExclusive)`.
 */
function secureRandomInt(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new Error(`Invalid upper bound for secureRandomInt: ${maxExclusive}`);
  }
  const cryptoObj = getCryptoApi();
  const maxUint32 = 0x1_0000_0000;
  const limit = Math.floor(maxUint32 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);

  while (true) {
    cryptoObj.getRandomValues(buf);
    const val = buf[0] ?? 0;
    if (val < limit) {
      return val % maxExclusive;
    }
  }
}

function pickRandomChar(charset: string): string {
  const idx = secureRandomInt(charset.length);
  return charset.charAt(idx);
}

function shuffleChars(chars: string[]): string {
  const copy = [...chars];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = secureRandomInt(i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy.join('');
}

export function evaluatePasswordStrength(password: string): PasswordStrengthEvaluation {
  const value = typeof password === 'string' ? password : '';
  const minLength = value.length >= PASSWORD_MIN_LENGTH && value.length <= PASSWORD_MAX_LENGTH;
  const hasUppercase = /[A-Z]/.test(value);
  const hasLowercase = /[a-z]/.test(value);
  const hasNumber = /[0-9]/.test(value);
  const hasSymbol = /[^A-Za-z0-9\s]/.test(value);
  const noWhitespace = value.length > 0 && !/\s/.test(value);

  const primaryChecks = [minLength, hasUppercase, hasLowercase, hasNumber, hasSymbol];
  const score = primaryChecks.filter(Boolean).length;
  const isValid = primaryChecks.every(Boolean) && noWhitespace;

  const rules: PasswordRuleResult[] = [
    { id: 'length', label: `At least ${PASSWORD_MIN_LENGTH} characters`, met: minLength },
    { id: 'upper', label: 'One uppercase letter (A–Z)', met: hasUppercase },
    { id: 'lower', label: 'One lowercase letter (a–z)', met: hasLowercase },
    { id: 'number', label: 'One number (0–9)', met: hasNumber },
    { id: 'symbol', label: 'One special character (!@#$…)', met: hasSymbol },
    { id: 'noSpaces', label: 'No spaces or whitespace', met: noWhitespace },
  ];

  return {
    minLength,
    hasUppercase,
    hasLowercase,
    hasNumber,
    hasSymbol,
    noWhitespace,
    isValid,
    score,
    rules,
  };
}

export function extractEmailPasswordPrefix(email?: string): string {
  if (!email || typeof email !== 'string') {
    return 'Staff';
  }
  const localPart = email.trim().split('@')[0] ?? '';
  const lettersOnly = localPart.replace(/[^a-zA-Z]/g, '');
  if (lettersOnly.length < 3) {
    return 'Staff';
  }
  const capped = lettersOnly.slice(0, 6).toLowerCase();
  return capped.charAt(0).toUpperCase() + capped.slice(1);
}

/**
 * Generates a cryptographically secure staff password guaranteed to satisfy
 * all backend `@IsStrongPassword` and whitespace rules.
 */
export function generateStaffPassword(options: GenerateStaffPasswordOptions = {}): string {
  const mode: StaffPasswordGeneratorMode = options.mode ?? 'RANDOM';

  if (mode === 'EMAIL_REFERENCE') {
    const prefix = extractEmailPasswordPrefix(options.email);
    const suffixParts = [
      pickRandomChar(PASSWORD_SYMBOL_CHARS),
      pickRandomChar(PASSWORD_DIGIT_CHARS),
      pickRandomChar(PASSWORD_DIGIT_CHARS),
      pickRandomChar(PASSWORD_UPPERCASE_CHARS),
      pickRandomChar(PASSWORD_SYMBOL_CHARS),
      pickRandomChar(PASSWORD_DIGIT_CHARS),
      pickRandomChar(PASSWORD_LOWERCASE_CHARS),
      pickRandomChar(PASSWORD_UPPERCASE_CHARS),
      pickRandomChar(PASSWORD_DIGIT_CHARS),
    ];
    const targetLength = Math.max(13, prefix.length + 7);
    while (prefix.length + suffixParts.length < targetLength) {
      suffixParts.push(pickRandomChar(ALL_PASSWORD_CHARS));
    }
    const candidate = `${prefix}${suffixParts.slice(0, targetLength - prefix.length).join('')}`;
    if (evaluatePasswordStrength(candidate).isValid) {
      return candidate;
    }
  }

  const targetLength = Math.max(
    14,
    Math.min(PASSWORD_MAX_LENGTH, Math.floor(options.length ?? 14)),
  );

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const required = [
      pickRandomChar(PASSWORD_UPPERCASE_CHARS),
      pickRandomChar(PASSWORD_UPPERCASE_CHARS),
      pickRandomChar(PASSWORD_LOWERCASE_CHARS),
      pickRandomChar(PASSWORD_LOWERCASE_CHARS),
      pickRandomChar(PASSWORD_DIGIT_CHARS),
      pickRandomChar(PASSWORD_DIGIT_CHARS),
      pickRandomChar(PASSWORD_SYMBOL_CHARS),
      pickRandomChar(PASSWORD_SYMBOL_CHARS),
    ];

    while (required.length < targetLength) {
      required.push(pickRandomChar(ALL_PASSWORD_CHARS));
    }

    const candidate = shuffleChars(required);
    if (evaluatePasswordStrength(candidate).isValid) {
      return candidate;
    }
  }

  throw new Error('Failed to generate a valid strong password.');
}
