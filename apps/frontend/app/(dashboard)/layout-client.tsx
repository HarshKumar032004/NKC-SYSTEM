'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuthStore } from '@/store/auth-store';
import type { UserProfile } from '@/store/auth-store';
import { apiClient } from '@/lib/api/client';
import { cn } from '@/lib/utils';

import {
  LayoutDashboard, Settings, Users, GraduationCap,
  Building2, MapPin, TrendingUp, UserCheck, Package, UserPlus,
  CalendarCheck, ClipboardList, CreditCard, Calendar, Wrench,
  ChevronDown, Search
} from 'lucide-react';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup,
  SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem,
  SidebarProvider, SidebarTrigger, SidebarInset,
} from '@/components/ui/sidebar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
  DropdownMenuRadioGroup, DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu';
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList,
  BreadcrumbPage, BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { CommandPalette } from '@/components/ui/command-palette';
import { AccountMenu } from '@/components/shell/account-menu';

// ── Navigation groups ──────────────────────────────────────────────────────
const NAV_GROUPS = [
  {
    label: 'Overview',
    items: [
      { name: 'Dashboard', href: '/', icon: LayoutDashboard },
      { name: 'Reports', href: '/reports', icon: TrendingUp },
    ],
  },
  {
    label: 'Academics',
    items: [
      { name: 'Admissions', href: '/admissions', icon: UserPlus },
      { name: 'Students', href: '/students', icon: GraduationCap },
      { name: 'Attendance', href: '/attendance', icon: CalendarCheck },
      { name: 'Exams', href: '/exams', icon: ClipboardList },
      { name: 'Batches', href: '/batches', icon: Building2 },
    ],
  },
  {
    label: 'Finance',
    items: [
      { name: 'Fees & Payments', href: '/fees', icon: CreditCard },
    ],
  },
  {
    label: 'Operations',
    items: [
      { name: 'Timetable', href: '/timetable', icon: Calendar },
      { name: 'Rooms', href: '/rooms', icon: Building2 },
      { name: 'Inventory', href: '/operations/inventory', icon: Package },
      { name: 'Branches', href: '/branches', icon: Building2 },
    ],
  },
  {
    label: 'Human Resources',
    items: [
      { name: 'Staff & Access', href: '/staff', icon: Users },
      { name: 'HR & Payroll', href: '/hr', icon: UserCheck },
      { name: 'Maintenance', href: '/maintenance', icon: Wrench },
    ],
  },
  {
    label: 'System',
    items: [
      { name: 'Settings', href: '/settings', icon: Settings },
    ],
  },
];

// ── Breadcrumb helper ──────────────────────────────────────────────────────
function getPageLabel(pathname: string): string {
  const segMap: Record<string, string> = {
    '': 'Dashboard',
    'admissions': 'Admissions',
    'students': 'Students',
    'attendance': 'Attendance',
    'exams': 'Exams',
    'fees': 'Fees',
    'timetable': 'Timetable',
    'reports': 'Reports',
    'staff': 'Staff & Access',
    'hr': 'HR & Payroll',
    'operations': 'Operations',
    'maintenance': 'Maintenance',
    'settings': 'Settings',
    'branches': 'Branches',
    'rooms': 'Rooms',
    'batches': 'Batches',
    'new': 'New',
    'edit': 'Edit',
  };
  const segs = pathname.split('/').filter(Boolean);
  if (segs.length === 0) return 'Dashboard';
  return segMap[segs[segs.length - 1]] ?? segs[segs.length - 1];
}

function getParentLabel(pathname: string): { label: string; href: string } | null {
  const segs = pathname.split('/').filter(Boolean);
  if (segs.length <= 1) return null;
  const segMap: Record<string, string> = {
    'students': 'Students', 'exams': 'Exams', 'fees': 'Fees',
    'admissions': 'Admissions', 'branches': 'Branches',
    'operations': 'Operations', 'hr': 'HR & Payroll',
  };
  return { label: segMap[segs[0]] ?? segs[0], href: `/${segs[0]}` };
}

// ── Layout ─────────────────────────────────────────────────────────────────
export default function DashboardLayout({
  children,
  initialUser = null,
}: {
  children: ReactNode;
  initialUser?: UserProfile | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const storedUser = useAuthStore(s => s.user);
  const user = storedUser ?? initialUser;
  const activeBranchId = useAuthStore(s => s.activeBranchId);
  const setBranchId = useAuthStore(s => s.setBranchId);
  const logout = useAuthStore(s => s.logout);
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    if (initialUser && (!useAuthStore.getState().user || useAuthStore.getState().user?.id !== initialUser.id)) {
      useAuthStore.getState().setAuth(initialUser);
    }
  }, [initialUser]);

  useEffect(() => {
    if (!activeBranchId || typeof document === 'undefined') return;
    const expectedCookie = `activeBranchId=${encodeURIComponent(activeBranchId)}`;
    const hasCookie = document.cookie.split('; ').some((cookie) => cookie === expectedCookie);
    if (!hasCookie) {
      document.cookie = `${expectedCookie}; Path=/; SameSite=Lax; Max-Age=2592000`;
      router.refresh();
    }
  }, [activeBranchId, router]);

  const handleBranchChange = (branchId: string) => {
    setBranchId(branchId);
    router.refresh();
  };

  const handleLogout = async (e?: React.MouseEvent) => {
    e?.preventDefault();
    try { await apiClient.post('/auth/logout'); } catch { /* silent */ }
    await logout();
    if (typeof window !== 'undefined') window.location.href = '/login';
  };

  useEffect(() => {
    const controller = new AbortController();
    apiClient.get('/branches', { signal: controller.signal }).then(res => {
      setBranches(res.data);
      if (res.data.length > 0 && !useAuthStore.getState().activeBranchId) {
        setBranchId(res.data[0].id);
        router.refresh();
      }
    }).catch((err) => {
      if (err.name !== 'CanceledError' && err.code !== 'ERR_CANCELED') console.error(err);
    });
    return () => controller.abort();
  }, [setBranchId, router]);

  const parent = getParentLabel(pathname);
  const pageLabel = getPageLabel(pathname);

  return (
    <>
      <SidebarProvider>
        <div className="flex min-h-svh w-full bg-background">

          {/* ── SIDEBAR ── */}
          <Sidebar variant="sidebar" collapsible="icon" className="border-r border-sidebar-border">

            {/* Logo */}
            <SidebarHeader className="border-b border-sidebar-border px-3 py-3 group-data-[collapsible=icon]:px-2">
              <div className="flex min-h-9 items-center gap-2.5 group-data-[collapsible=icon]:justify-center">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="flex min-w-0 flex-col group-data-[collapsible=icon]:hidden">
                  <span className="text-sm font-semibold leading-tight text-foreground">NKC IMS</span>
                  <span className="text-[10px] leading-tight text-content-muted">Management System</span>
                </div>
              </div>
            </SidebarHeader>

            {/* Navigation */}
            <SidebarContent className="px-2 py-3 pb-20">
              <nav aria-label="Primary navigation">
              {NAV_GROUPS.map((group) => (
                <SidebarGroup key={group.label} className="mb-2 px-1">
                  <SidebarGroupLabel className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-content-subtle">
                    {group.label}
                  </SidebarGroupLabel>
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {group.items.map((item) => {
                        const isActive =
                          item.href === '/'
                            ? pathname === '/'
                            : pathname === item.href || pathname.startsWith(`${item.href}/`);
                        return (
                          <SidebarMenuItem key={item.name}>
                            <SidebarMenuButton
                              asChild
                              isActive={isActive}
                              aria-current={isActive ? 'page' : undefined}
                              tooltip={item.name}
                              className={cn(
                                'relative w-full rounded-md text-sm transition-[background-color,color,border-color] duration-150',
                                isActive
                                  ? [
                                    'bg-sidebar-accent font-medium text-sidebar-accent-foreground',
                                    'border-l-2 border-sidebar-primary',
                                  ].join(' ')
                                  : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                              )}
                            >
                              <Link
                                href={item.href}
                                prefetch={false}
                                className="flex items-center gap-2.5 px-2 py-1.5 text-sm group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
                              >
                                <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                                <span className="truncate group-data-[collapsible=icon]:hidden">{item.name}</span>
                              </Link>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        );
                      })}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              ))}
              </nav>
            </SidebarContent>

            {/* User Footer */}
            <SidebarFooter className="border-t border-sidebar-border p-3 group-data-[collapsible=icon]:p-2">
              <AccountMenu
                email={user?.email}
                role={user?.role}
                onLogout={handleLogout}
              />
            </SidebarFooter>
          </Sidebar>

          <SidebarInset className="flex min-w-0 flex-1 flex-col overflow-x-hidden bg-background">
            <div className="flex min-h-svh flex-1 flex-col">
              <header className="sticky top-0 z-20 flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-surface/95 px-3 backdrop-blur-xs supports-[backdrop-filter]:bg-surface/85 sm:px-4">
                <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                  {/* Sidebar Toggle */}
                  <SidebarTrigger
                    className="shrink-0 text-content-muted hover:bg-muted hover:text-foreground"
                    aria-label="Toggle sidebar"
                  />

                  {/* Breadcrumb */}
                  <div className="hidden min-w-0 md:block">
                    <Breadcrumb>
                      <BreadcrumbList>
                        <BreadcrumbItem>
                          <BreadcrumbLink
                            href="/"
                            className="text-content-muted hover:text-foreground"
                          >
                            Home
                          </BreadcrumbLink>
                        </BreadcrumbItem>
                        {parent && (
                          <>
                            <BreadcrumbSeparator />
                            <BreadcrumbItem>
                              <BreadcrumbLink
                                href={parent.href}
                                className="text-content-muted hover:text-foreground"
                              >
                                {parent.label}
                              </BreadcrumbLink>
                            </BreadcrumbItem>
                          </>
                        )}
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                          <BreadcrumbPage className="max-w-[24ch] text-sm">
                            {pageLabel}
                          </BreadcrumbPage>
                        </BreadcrumbItem>
                      </BreadcrumbList>
                    </Breadcrumb>
                  </div>
                </div>

                {/* Global Search Bar (Cmd+K Trigger) */}
                <div className="hidden max-w-md flex-1 px-4 lg:block xl:px-8">
                  <button
                    type="button"
                    onClick={() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))}
                    aria-label="Open command palette"
                    aria-keyshortcuts="Control+K Meta+K"
                    className="flex h-9 w-full items-center rounded-md border border-border bg-surface-muted px-3 text-sm text-content-muted transition-[background-color,border-color,color] hover:border-border-strong hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  >
                    <Search className="mr-2 h-4 w-4 text-content-subtle" aria-hidden="true" />
                    <span className="flex-1 text-left text-xs font-medium">Search…</span>
                    <kbd className="hidden h-5 items-center gap-1 rounded border border-border bg-surface px-1.5 font-mono text-[10px] font-medium text-content-muted shadow-xs sm:inline-flex">
                      <span className="text-[10px]">⌘</span>K
                    </kbd>
                  </button>
                </div>

                <div className="flex shrink-0 items-center gap-1 sm:gap-2">
                  {/* Mobile / Tablet Search Trigger */}
                  <button
                    type="button"
                    onClick={() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))}
                    aria-label="Open command palette"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-md text-content-muted transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus lg:hidden"
                  >
                    <Search className="h-4 w-4" aria-hidden="true" />
                  </button>

                  {/* Branch Switcher */}
                  {user?.role === 'SUPER_ADMIN' && (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        className="flex min-h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-2 text-sm text-content-muted transition-[background-color,border-color,color] hover:border-border-strong hover:bg-surface-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus sm:px-2.5"
                        aria-label={`Switch branch. Current branch: ${branches.find(b => b.id === activeBranchId)?.name ?? 'Not selected'}`}
                      >
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-content-subtle" aria-hidden="true" />
                        <span className="hidden max-w-[120px] truncate sm:inline">
                          {branches.find(b => b.id === activeBranchId)?.name ?? 'Select branch'}
                        </span>
                        <ChevronDown className="ml-0.5 h-3.5 w-3.5 shrink-0 text-content-subtle" aria-hidden="true" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-[200px]">
                        <DropdownMenuLabel className="font-normal text-content-muted">Switch branch</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuRadioGroup
                          value={activeBranchId ?? undefined}
                          onValueChange={handleBranchChange}
                        >
                          {branches.length > 0 ? branches.map((branch) => (
                            <DropdownMenuRadioItem key={branch.id} value={branch.id}>
                              {branch.name}
                            </DropdownMenuRadioItem>
                          )) : (
                            <DropdownMenuItem disabled>No branches available</DropdownMenuItem>
                          )}
                        </DropdownMenuRadioGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}

                  {/* Notification Bell */}
                  <NotificationBell />

                  {/* User Avatar */}
                  <AccountMenu
                    email={user?.email}
                    role={user?.role}
                    onLogout={handleLogout}
                    compact
                  />
                </div>
              </header>

              {/* Page Content */}
              <div className="min-w-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-8" tabIndex={-1}>
                <div className="mx-auto w-full max-w-[1600px]">
                  {children}
                </div>
              </div>
            </div>
          </SidebarInset>
        </div>
      </SidebarProvider>
      <CommandPalette />
    </>
  );
}
