/**
 * Attendance & Notification Utility Functions
 */

/**
 * Validates that dateStr is a real Gregorian calendar date in format YYYY-MM-DD.
 * Handles JavaScript's legacy 2-digit/year-0-99 mapping safely by explicitly enforcing
 * the supported academic operational year range (2000–2099) and using setFullYear.
 * Rejects invalid calendar dates such as '2026-02-30', non-leap '2025-02-29', and out-of-range years.
 */
export function isValidCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [year, month, day] = dateStr.split('-').map(Number);
  // Explicitly enforce supported institute academic operational year range (2000-2099):
  if (year < 2000 || year > 2099) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;

  const d = new Date();
  d.setFullYear(year, month - 1, day);
  return (
    d.getFullYear() === year &&
    d.getMonth() === month - 1 &&
    d.getDate() === day
  );
}

/**
 * Normalizes phone numbers to a canonical E.164 string format.
 * - Strips whitespace, dashes, parentheses, dots.
 * - For Indian numbers (national 10-digit mobile starting with 6-9, optionally with leading 0 or 91):
 *   Canonicalizes equivalent formats to '+91' + 10-digit number (e.g. '9876543210', '+919876543210', '09876543210', '919876543210', '+91 98765-43210' -> '+919876543210').
 * - For non-Indian international numbers starting with '+':
 *   Preserves valid E.164 (+[1-9]\d{9,14}), e.g. '+14155552671' -> '+14155552671'.
 * - Does NOT blindly prepend '+91' to non-Indian numbers or arbitrary short strings.
 * - Returns null for invalid or ambiguous inputs.
 */
export function normalizePhoneNumber(rawPhone: string): string | null {
  if (!rawPhone || typeof rawPhone !== 'string') return null;
  const cleaned = rawPhone.replace(/[\s\-\(\)\.]/g, '');
  if (!cleaned) return null;

  // 1. Indian numbers:
  if (cleaned.startsWith('+91')) {
    return /^\+91[6-9]\d{9}$/.test(cleaned) ? cleaned : null;
  }
  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  if (/^0[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned.slice(1)}`;
  }
  if (/^91[6-9]\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }

  // 2. Non-Indian international E.164 (must start with '+' followed by country code other than 91, total 10 to 15 digits)
  if (/^\+[1-9]\d{9,14}$/.test(cleaned)) {
    return cleaned;
  }

  return null;
}
