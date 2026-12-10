import { apiClient } from './client';

export async function openAuthenticatedPdf(
  endpoint: string,
  filename = 'document.pdf',
): Promise<void> {
  const res = await apiClient.get(endpoint, { responseType: 'blob' });
  const blob = new Blob([res.data], { type: 'application/pdf' });
  const objectUrl = URL.createObjectURL(blob);

  const popup = window.open(objectUrl, '_blank', 'noopener,noreferrer');
  if (!popup) {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 60_000);
}
