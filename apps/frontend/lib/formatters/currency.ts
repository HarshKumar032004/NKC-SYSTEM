const indianCurrencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Format an integer paise value for display without changing the API value. */
export function formatCurrencyFromPaise(value: number | string | null | undefined): string {
  const paise = Number(value ?? 0);
  return indianCurrencyFormatter.format(Number.isFinite(paise) ? paise / 100 : 0);
}
