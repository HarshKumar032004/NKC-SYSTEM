import { cookies } from 'next/headers';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:3001';
const BACKEND_API_URL = `${BACKEND_URL.replace(/\/$/, '')}/api/v1`;

export async function serverFetch(endpoint: string, options: RequestInit = {}) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get('accessToken')?.value;

  const headers = new Headers(options.headers);
  
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }
  
  // Forward cookies to backend if needed (e.g. for refresh token logic)
  const allCookies = cookieStore.getAll().map(c => `${c.name}=${c.value}`).join('; ');
  if (allCookies) {
    headers.set('Cookie', allCookies);
  }

  const response = await fetch(`${BACKEND_API_URL}${endpoint}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    throw new Error(`Server fetch failed: ${response.statusText}`);
  }

  return response.json();
}
