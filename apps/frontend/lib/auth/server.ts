import { cookies } from 'next/headers';
import { jwtVerify, JWTPayload } from 'jose';

export interface UserSession extends JWTPayload {
  sub?: string;
  email?: string;
  role?: string;
  branchId?: string;
}

export async function getSession(): Promise<UserSession | null> {
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get('refreshToken')?.value;

  if (!refreshToken) {
    return null;
  }

  try {
    const secretKey = process.env.JWT_REFRESH_SECRET;
    if (!secretKey) {
      throw new Error('JWT_REFRESH_SECRET is not configured in the environment');
    }
    const secret = new TextEncoder().encode(secretKey);
    const { payload } = await jwtVerify(refreshToken, secret);
    
    return payload as UserSession;
  } catch (e) {
    console.error('Server-side token validation failed:', e);
    return null;
  }
}
