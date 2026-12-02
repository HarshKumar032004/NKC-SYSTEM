'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth-store';
import type { UserProfile } from '@/store/auth-store';
import { apiClient } from '@/lib/api/client';
import { RouteProgress } from '@/components/ui/route-progress';
import { cn } from '@/lib/utils';

import {
  Building2,
  Calendar,
  CalendarCheck,
  CalendarRange,
  ChevronDown,
  ClipboardList,
  CreditCard,
  DoorOpen,
  GraduationCap,
  Layers,
  LayoutDashboard,
  MapPin,
  Package,
  Search,
  Settings,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  Wrench,
} from 'lucide-react';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { CommandPalette } from '@/components/ui/command-palette';
import { AccountMenu } from '@/components/shell/account-menu';
import { ThemeToggle } from '@/components/theme/theme-toggle';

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
      { name: 'Batches', href: '/batches', icon: Layers },
      { name: 'Academic Sessions', href: '/sessions', icon: CalendarRange },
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
      { name: 'Rooms', href: '/rooms', icon: DoorOpen },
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

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PAGE_SEG_MAP = new Map<string, string>([
  ['', 'Dashboard'],
  ['admissions', 'Admissions'],
  ['performance', 'Performance'],
  ['students', 'Students'],
  ['attendance', 'Attendance'],
  ['exams', 'Exams'],
  ['marks-entry', 'Marks Entry'],
  ['results', 'Results'],
  ['fees', 'Fees & Payments'],
  ['timetable', 'Timetable'],
  ['reports', 'Reports'],
  ['staff', 'Staff & Access'],
  ['hr', 'HR & Payroll'],
  ['payroll', 'Payroll'],
  ['operations', 'Operations'],
  ['inventory', 'Inventory'],
  ['id-cards', 'ID Cards'],
  ['maintenance', 'Maintenance'],
  ['settings', 'Settings'],
  ['notifications', 'Notifications'],
  ['branches', 'Branches'],
  ['rooms', 'Rooms'],
  ['batches', 'Batches'],
  ['sessions', 'Academic Sessions'],
  ['new', 'New'],
  ['edit', 'Edit'],
]);

const PARENT_SEG_MAP = new Map<string, string>([
  ['students', 'Students'],
  ['exams', 'Exams'],
  ['fees', 'Fees & Payments'],
  ['admissions', 'Admissions'],
  ['attendance', 'Attendance'],
  ['branches', 'Branches'],
  ['operations', 'Operations'],
  ['hr', 'HR & Payroll'],
  ['settings', 'Settings'],
]);

// ── Breadcrumb helpers ─────────────────────────────────────────────────────
function getPageLabel(pathname: string): string {
  const segs = pathname.split('/').filter(Boolean);
  if (segs.length === 0) return 'Dashboard';
  const last = segs[segs.length - 1];
  if (UUID_REGEX.test(last)) {
    const root = segs[0];
    if (root === 'students') return 'Student Profile';
    if (root === 'fees') return 'Fee Ledger';
    if (root === 'hr') return 'Faculty Profile';
    if (root === 'attendance') return 'Batch Attendance';
    return 'Details';
  }
  return PAGE_SEG_MAP.get(last) ?? last;
}

function getParentLabel(pathname: string): { label: string; href: string } | null {
  const segs = pathname.split('/').filter(Boolean);
  if (segs.length <= 1) return null;
  const root = segs[0];
  return { label: PARENT_SEG_MAP.get(root) ?? root, href: `/${root}` };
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
  const storedUser = useAuthStore((s) => s.user);
  const user = storedUser ?? initialUser;
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const setBranchId = useAuthStore((s) => s.setBranchId);
  const logout = useAuthStore((s) => s.logout);

  const { data: branches = [] } = useQuery<{ id: string; name: string }[]>({
    queryKey: ['branches'],
    queryFn: async ({ signal }) => {
      const res = await apiClient.get<{ id: string; name: string }[]>('/branches', { signal });
      return res.data;
    },
    enabled: Boolean(user),
    staleTime: 5 * 60 * 1000,
  });

  useEffect(() => {
    if (branches.length > 0 && !activeBranchId) {
      setBranchId(branches[0].id);
      router.refresh();
    }
  }, [branches, activeBranchId, setBranchId, router]);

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
    try {
      await apiClient.post('/auth/logout');
    } catch {
      /* silent */
    }
    await logout();
    if (typeof window !== 'undefined') window.location.href = '/login';
  };

  const parent = getParentLabel(pathname);
  const pageLabel = getPageLabel(pathname);
  const activeBranchName = branches.find((b) => b.id === activeBranchId)?.name;

  return (
    <>
      <RouteProgress />
      <SidebarProvider>
        <div className="flex min-h-svh w-full bg-background">
          {/* ── SIGNATURE DEEP CHARCOAL SIDEBAR ── */}
          <Sidebar
            variant="sidebar"
            collapsible="icon"
            className="border-r border-sidebar-border bg-sidebar text-sidebar-foreground"
          >
            {/* Brand Header */}
            <SidebarHeader className="border-b border-sidebar-border px-3 py-3 group-data-[collapsible=icon]:px-2">
              <Link
                href="/"
                className="flex min-h-9 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:justify-center"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-sidebar-primary/30 bg-sidebar-primary/15 text-sidebar-primary shadow-xs">
                  <span className="font-mono text-xs font-bold tracking-tighter">NK</span>
                </div>
                <div className="flex min-w-0 flex-col group-data-[collapsible=icon]:hidden">
                  <span className="text-sm font-semibold leading-tight tracking-tight text-sidebar-accent-foreground">
                    NKC IMS
                  </span>
                  <span className="text-[10px] font-medium uppercase tracking-[0.08em] text-sidebar-foreground/60">
                    Institute Suite
                  </span>
                </div>
              </Link>
            </SidebarHeader>

            {/* Navigation */}
            <SidebarContent className="px-2 py-3 pb-20">
              <nav aria-label="Primary navigation">
                {NAV_GROUPS.map((group) => (
                  <SidebarGroup key={group.label} className="mb-2 px-1 py-1">
                    <SidebarGroupLabel className="mb-1 h-6 px-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-sidebar-foreground/45">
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
                                  'group/nav relative w-full rounded-lg text-sm transition-[background-color,color,border-color] duration-150',
                                  'focus-visible:ring-sidebar-ring',
                                  isActive
                                    ? [
                                        'border-l-2 border-sidebar-primary bg-sidebar-accent font-medium text-sidebar-accent-foreground shadow-xs',
                                        'group-data-[collapsible=icon]:border-l-0 group-data-[collapsible=icon]:bg-sidebar-primary/15 group-data-[collapsible=icon]:text-sidebar-primary',
                                      ].join(' ')
                                    : 'text-sidebar-foreground/75 hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground'
                                )}
                              >
                                <Link
                                  href={item.href}
                                  prefetch={false}
                                  className="flex items-center gap-2.5 px-2.5 py-1.5 text-sm group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
                                >
                                  <item.icon
                                    className={cn(
                                      'h-4 w-4 shrink-0 transition-colors',
                                      isActive
                                        ? 'text-sidebar-primary'
                                        : 'text-sidebar-foreground/60 group-hover/nav:text-sidebar-accent-foreground'
                                    )}
                                    aria-hidden="true"
                                  />
                                  <span className="truncate group-data-[collapsible=icon]:hidden">
                                    {item.name}
                                  </span>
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

            {/* User Profile / Logout Footer */}
            <SidebarFooter className="border-t border-sidebar-border p-3 group-data-[collapsible=icon]:p-2">
              <AccountMenu
                email={user?.email}
                role={user?.role}
                onLogout={handleLogout}
                tone="sidebar"
              />
            </SidebarFooter>
          </Sidebar>

          {/* ── MAIN WORKSPACE ── */}
          <SidebarInset className="flex min-w-0 flex-1 flex-col overflow-x-hidden bg-background">
            <div className="flex min-h-svh flex-1 flex-col">
              {/* Sticky Top Header */}
              <header className="sticky top-0 z-20 flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-border/70 bg-background/80 px-3 backdrop-blur-md sm:px-5">
                <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                  {/* Sidebar Toggle */}
                  <SidebarTrigger
                    className="h-8 w-8 shrink-0 rounded-lg text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                    aria-label="Toggle sidebar"
                  />

                  {/* Dynamic Page Title (Mobile) */}
                  <span className="truncate text-sm font-semibold tracking-tight text-foreground md:hidden">
                    {pageLabel}
                  </span>

                  {/* Breadcrumb Context (Desktop) */}
                  <div className="hidden min-w-0 md:block">
                    <Breadcrumb>
                      <BreadcrumbList>
                        <BreadcrumbItem>
                          <BreadcrumbLink
                            href="/"
                            className="text-muted-foreground hover:text-foreground"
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
                                className="text-muted-foreground hover:text-foreground"
                              >
                                {parent.label}
                              </BreadcrumbLink>
                            </BreadcrumbItem>
                          </>
                        )}
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                          <BreadcrumbPage className="max-w-[26ch] text-sm font-semibold text-foreground">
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
                    onClick={() =>
                      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))
                    }
                    aria-label="Open command palette"
                    aria-keyshortcuts="Control+K Meta+K"
                    className="flex h-9 w-full items-center rounded-lg border border-border/80 bg-card/80 px-3 text-sm text-muted-foreground shadow-xs transition-[background-color,border-color,color] duration-150 hover:border-border-strong hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Search className="mr-2 h-4 w-4 text-muted-foreground/80" aria-hidden="true" />
                    <span className="flex-1 text-left text-xs font-medium">
                      Jump to page or action…
                    </span>
                    <kbd className="hidden h-5 items-center gap-0.5 rounded border border-border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground sm:inline-flex">
                      <span className="text-[10px]">⌘</span>K
                    </kbd>
                  </button>
                </div>

                {/* Right Utility Cluster */}
                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                  {/* Mobile / Tablet Search Trigger */}
                  <button
                    type="button"
                    onClick={() =>
                      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))
                    }
                    aria-label="Open command palette"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
                  >
                    <Search className="h-4 w-4" aria-hidden="true" />
                  </button>

                  {/* Branch Switcher (SUPER_ADMIN) */}
                  {user?.role === 'SUPER_ADMIN' && (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        className="flex min-h-9 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-2.5 text-sm text-foreground shadow-xs transition-[background-color,border-color,color] duration-150 hover:border-border-strong hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label={`Switch branch. Current branch: ${activeBranchName ?? 'Not selected'}`}
                      >
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                        <span className="hidden max-w-[130px] truncate text-xs font-medium sm:inline">
                          {activeBranchName ?? 'Select branch'}
                        </span>
                        <ChevronDown
                          className="ml-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-[210px]">
                        <DropdownMenuLabel>Switch branch</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuRadioGroup
                          value={activeBranchId ?? undefined}
                          onValueChange={handleBranchChange}
                        >
                          {branches.length > 0 ? (
                            branches.map((branch) => (
                              <DropdownMenuRadioItem key={branch.id} value={branch.id}>
                                {branch.name}
                              </DropdownMenuRadioItem>
                            ))
                          ) : (
                            <DropdownMenuItem disabled>No branches available</DropdownMenuItem>
                          )}
                        </DropdownMenuRadioGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}

                  {/* Theme Toggle */}
                  <ThemeToggle />

                  {/* Notification Bell */}
                  <NotificationBell />

                  {/* User Avatar Menu */}
                  <AccountMenu
                    email={user?.email}
                    role={user?.role}
                    onLogout={handleLogout}
                    compact
                    tone="header"
                  />
                </div>
              </header>

              {/* Page Content */}
              <div
                className="min-w-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-8"
                tabIndex={-1}
              >
                <div className="mx-auto w-full max-w-[1600px]">{children}</div>
              </div>
            </div>
          </SidebarInset>
        </div>
      </SidebarProvider>
      <CommandPalette />
    </>
  );
}
