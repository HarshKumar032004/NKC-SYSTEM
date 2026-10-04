export function formatSensitiveIdentifier(value: string | null | undefined): string {
  if (!value) return 'N/A';
  const normalized = value.replace(/\s+/g, '');
  if (normalized.length <= 4) return '••••';
  return `••••••••${normalized.slice(-4)}`;
}
