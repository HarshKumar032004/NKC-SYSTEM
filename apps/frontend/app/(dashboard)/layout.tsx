import type { ReactNode } from 'react';
import DashboardLayoutClient from './layout-client';
import { getSession } from '@/lib/auth/server';
import type { UserProfile } from '@/store/auth-store';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  const initialUser: UserProfile | null =
    session?.sub && session.email && session.role && session.branchId
      ? {
          id: session.sub,
          email: session.email,
          name: session.name ?? null,
          phone: session.phone ?? null,
          designation: session.designation ?? null,
          role: session.role,
          branchId: session.branchId,
          branchName: session.branchName ?? null,
        }
      : null;

  return <DashboardLayoutClient initialUser={initialUser}>{children}</DashboardLayoutClient>;
}
