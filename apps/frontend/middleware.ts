import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { canAccessRoute, getDefaultRouteForRole, isPortalRole, isStudentRole } from '@/lib/rbac';

const publicPaths = ['/login', '/login/mfa', '/forgot-password', '/reset-password'];

function clearAuthCookies(response: NextResponse) {
  response.cookies.set('accessToken', '', { path: '/', maxAge: 0 });
  response.cookies.set('refreshToken', '', { path: '/', maxAge: 0 });
  response.cookies.set('activeBranchId', '', { path: '/', maxAge: 0 });
  return response;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith('/api') ||
    pathname.startsWith('/_next/static') ||
    pathname.startsWith('/_next/image') ||
    pathname === '/favicon.ico'
  ) {
    return NextResponse.next();
  }

  const isPublicPath = publicPaths.includes(pathname);
  const refreshToken = request.cookies.get('refreshToken')?.value;

  let isValid = false;
  let userRole: string | undefined;

  if (refreshToken) {
    try {
      const secretKey = process.env.JWT_REFRESH_SECRET;
      if (!secretKey) {
        throw new Error('JWT_REFRESH_SECRET is not configured in the environment');
      }
      const secret = new TextEncoder().encode(secretKey);
      const { payload } = await jwtVerify(refreshToken, secret);
      userRole = typeof payload.role === 'string' ? payload.role : undefined;
      isValid = Boolean(userRole);
    } catch (e) {
      console.error('Middleware token validation failed:', e);
      isValid = false;
    }
  }

  // Explicitly block STUDENT or unrecognized non-portal roles from accessing the ERP portal
  if (isValid && (!isPortalRole(userRole) || isStudentRole(userRole))) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('error', 'portal_restricted');
    return clearAuthCookies(NextResponse.redirect(loginUrl));
  }

  if (!isPublicPath) {
    if (!isValid) {
      return NextResponse.redirect(new URL('/login', request.url));
    }

    if (!canAccessRoute(userRole, pathname)) {
      const fallbackPath = getDefaultRouteForRole(userRole);
      const targetUrl = new URL(fallbackPath, request.url);
      targetUrl.searchParams.set('unauthorized', '1');
      return NextResponse.redirect(targetUrl);
    }
  }

  if (isPublicPath && isValid && (pathname === '/login' || pathname === '/login/mfa')) {
    return NextResponse.redirect(new URL(getDefaultRouteForRole(userRole), request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
