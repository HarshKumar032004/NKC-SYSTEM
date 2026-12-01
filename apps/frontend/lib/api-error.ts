import { isAxiosError } from 'axios';

interface ApiValidationErrorItem {
  path?: string | string[];
  field?: string;
  message?: string;
}

interface ApiErrorPayload {
  statusCode?: number;
  message?: string | string[];
  error?: string;
  errors?: Array<string | ApiValidationErrorItem>;
}

const GENERIC_STATUS_MESSAGES = new Set([
  'bad request',
  'unauthorized',
  'forbidden',
  'not found',
  'conflict',
  'unprocessable entity',
  'too many requests',
  'internal server error',
  'service unavailable',
  'bad gateway',
  'gateway timeout',
]);

function isRawTransportMessage(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.startsWith('request failed with status code ') ||
    lower === 'axioserror' ||
    lower.startsWith('axioserror:')
  );
}

function isUsefulMessage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (isRawTransportMessage(trimmed)) return false;
  if (GENERIC_STATUS_MESSAGES.has(trimmed.toLowerCase())) return false;
  return true;
}

function formatValidationErrors(errors: unknown): string | null {
  if (!Array.isArray(errors) || errors.length === 0) return null;

  const formatted: string[] = [];
  for (const item of errors) {
    if (typeof item === 'string' && isUsefulMessage(item)) {
      formatted.push(item.trim());
      continue;
    }

    if (typeof item === 'object' && item !== null) {
      const record = item as ApiValidationErrorItem;
      const msg = typeof record.message === 'string' ? record.message.trim() : '';
      if (!msg || !isUsefulMessage(msg)) continue;

      const rawPath = Array.isArray(record.path) ? record.path.join('.') : record.path ?? record.field;
      if (rawPath && !msg.toLowerCase().includes(rawPath.toLowerCase())) {
        formatted.push(`${rawPath}: ${msg}`);
      } else {
        formatted.push(msg);
      }
    }
  }

  const unique = Array.from(new Set(formatted)).slice(0, 3);
  return unique.length > 0 ? unique.join('; ') : null;
}

function statusDefaultMessage(status: number | undefined, fallback: string): string {
  switch (status) {
    case 400:
    case 422:
      return 'Please check the entered details and try again.';
    case 401:
      return 'Your session has expired. Please sign in again.';
    case 403:
      return 'You do not have permission to perform this action.';
    case 404:
      return 'The requested record could not be found.';
    case 409:
      return 'This action conflicts with an existing record.';
    case 429:
      return 'Too many requests in a short time. Please wait a moment and try again.';
    default:
      if (status !== undefined && status >= 500) {
        return 'A server error occurred while completing this request. Please try again shortly.';
      }
      return fallback;
  }
}

function extractPayloadMessage(payload: unknown): string | null {
  if (!payload) return null;

  if (typeof payload === 'string') {
    return isUsefulMessage(payload) ? payload.trim() : null;
  }

  if (typeof payload !== 'object') return null;
  const data = payload as ApiErrorPayload;

  const formattedErrors = formatValidationErrors(data.errors);
  if (formattedErrors) return formattedErrors;

  if (Array.isArray(data.message)) {
    const messages = data.message
      .filter((entry): entry is string => typeof entry === 'string' && isUsefulMessage(entry))
      .map((entry) => entry.trim());
    const unique = Array.from(new Set(messages)).slice(0, 3);
    if (unique.length > 0) return unique.join('; ');
  }

  if (typeof data.message === 'string' && isUsefulMessage(data.message)) {
    return data.message.trim();
  }

  if (typeof data.error === 'string' && isUsefulMessage(data.error)) {
    return data.error.trim();
  }

  return null;
}

export function extractApiErrorStatus(error: unknown): number | undefined {
  if (isAxiosError(error)) {
    return error.response?.status;
  }

  if (typeof error === 'object' && error !== null) {
    const candidate = error as {
      status?: unknown;
      statusCode?: unknown;
      response?: { status?: unknown };
    };
    if (typeof candidate.response?.status === 'number') return candidate.response.status;
    if (typeof candidate.status === 'number') return candidate.status;
    if (typeof candidate.statusCode === 'number') return candidate.statusCode;
  }

  return undefined;
}

/**
 * Extracts a direct, user-facing error message from Axios, Fetch, or unknown exceptions.
 * Never returns raw HTTP wrapper strings such as "Request failed with status code 500".
 */
export function getApiErrorMessage(
  error: unknown,
  fallback = 'Unable to complete the request. Please try again.'
): string {
  if (!error) return fallback;

  if (isAxiosError(error)) {
    if (error.code === 'ECONNABORTED' || error.message.toLowerCase().includes('timeout')) {
      return 'The request timed out. Please check your connection and try again.';
    }

    if (error.code === 'ERR_NETWORK' || (!error.response && error.request)) {
      return 'Unable to reach the server. Check your internet connection and try again.';
    }

    const payloadMsg = extractPayloadMessage(error.response?.data);
    if (payloadMsg) return payloadMsg;

    const status = error.response?.status;
    if (status !== undefined) {
      return statusDefaultMessage(status, fallback);
    }

    if (isUsefulMessage(error.message)) {
      return error.message.trim();
    }

    return fallback;
  }

  if (typeof error === 'object') {
    const obj = error as { data?: unknown; response?: { data?: unknown } };
    const directPayloadMsg =
      extractPayloadMessage(obj.response?.data) ??
      extractPayloadMessage(obj.data) ??
      extractPayloadMessage(error);
    if (directPayloadMsg) return directPayloadMsg;

    const status = extractApiErrorStatus(error);
    if (status !== undefined) {
      return statusDefaultMessage(status, fallback);
    }
  }

  if (error instanceof Error) {
    if (error.name === 'AbortError' || error.message.toLowerCase().includes('timeout')) {
      return 'The request timed out. Please try again.';
    }
    if (error.message.toLowerCase().includes('failed to fetch')) {
      return 'Unable to reach the server. Check your internet connection and try again.';
    }
    return isUsefulMessage(error.message) ? error.message.trim() : fallback;
  }

  if (typeof error === 'string' && isUsefulMessage(error)) {
    return error.trim();
  }

  return fallback;
}
