type DecimalParts = {
  s: number;
  e: number;
  d: number[];
};

function isDecimalParts(value: unknown): value is DecimalParts {
  if (!value || typeof value !== 'object') return false;

  const candidate = value as Partial<DecimalParts>;
  return (
    typeof candidate.s === 'number' &&
    typeof candidate.e === 'number' &&
    Array.isArray(candidate.d) &&
    candidate.d.every((digit) => typeof digit === 'number')
  );
}

/** Format a serialized Prisma Decimal without converting through a float. */
export function formatDecimal(value: unknown, fallback = '0'): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : fallback;
  if (!isDecimalParts(value)) return fallback;
  if (value.s === 0 || value.d.length === 0) return '0';

  const coefficient = value.d
    .map((digit, index) => (index === 0 ? String(digit) : String(digit).padStart(7, '0')))
    .join('');
  const decimalIndex = value.e + 1;

  let formatted: string;
  if (decimalIndex <= 0) {
    formatted = `0.${'0'.repeat(-decimalIndex)}${coefficient}`;
  } else if (decimalIndex >= coefficient.length) {
    formatted = `${coefficient}${'0'.repeat(decimalIndex - coefficient.length)}`;
  } else {
    formatted = `${coefficient.slice(0, decimalIndex)}.${coefficient.slice(decimalIndex)}`;
  }

  formatted = formatted.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return value.s < 0 ? `-${formatted}` : formatted;
}
