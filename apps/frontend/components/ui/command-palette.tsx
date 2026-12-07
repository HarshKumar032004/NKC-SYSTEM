'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity,
  Bell,
  Building,
  Calendar,
  CalendarCheck,
  CalendarRange,
  ClipboardList,
  CreditCard,
  DoorOpen,
  FileText,
  GraduationCap,
  IdCard,
  IndianRupee,
  Layers,
  LayoutDashboard,
  Moon,
  Package,
  Settings,
  Sun,
  User,
  UserCheck,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command';
import { startRouteProgress } from '@/components/ui/route-progress';
import { useTheme } from '@/components/theme/theme-provider';
import { canAccessRoute } from '@/lib/rbac';
import { useAuthStore } from '@/store/auth-store';

interface PaletteRouteItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

const NAVIGATION_ITEMS: readonly PaletteRouteItem[] = [
  { label: 'Dashboard', href: '/', icon: LayoutDashboard },
  { label: 'Reports', href: '/reports', icon: Activity },
  { label: 'Admissions', href: '/admissions', icon: GraduationCap },
  { label: 'Students', href: '/students', icon: Users },
  { label: 'Attendance', href: '/attendance', icon: CalendarCheck },
  { label: 'Exams', href: '/exams', icon: ClipboardList },
  { label: 'Batches', href: '/batches', icon: Layers },
  { label: 'Academic Sessions', href: '/sessions', icon: CalendarRange },
  { label: 'Fees & Payments', href: '/fees', icon: IndianRupee },
  { label: 'Timetable', href: '/timetable', icon: Calendar },
  { label: 'Rooms', href: '/rooms', icon: DoorOpen },
  { label: 'Inventory', href: '/operations/inventory', icon: Package },
  { label: 'ID Cards', href: '/operations/id-cards', icon: IdCard },
  { label: 'Branches', href: '/branches', icon: Building },
  { label: 'Staff & Access', href: '/staff', icon: Users },
  { label: 'Employees Directory', href: '/employees', icon: IdCard },
  { label: 'HR & Payroll', href: '/hr', icon: UserCheck },
  { label: 'Payroll Runs', href: '/hr/payroll', icon: CreditCard },
  { label: 'Maintenance', href: '/maintenance', icon: Wrench },
  { label: 'Settings', href: '/settings', icon: Settings },
  { label: 'Notification Templates', href: '/settings/notifications', icon: Bell },
];

const QUICK_ACTION_ITEMS: readonly PaletteRouteItem[] = [
  { label: 'Add New Student', href: '/students/new', icon: User },
  { label: 'Add New Employee', href: '/employees/new', icon: IdCard },
  { label: 'Create New Lead', href: '/admissions', icon: FileText },
  { label: 'Report Maintenance Issue', href: '/maintenance', icon: Wrench },
];

export function CommandPalette() {
  const [open, setOpen] = React.useState(false);
  const router = useRouter();
  const userRole = useAuthStore((s) => s.user?.role);
  const { resolvedTheme, toggleTheme, mounted } = useTheme();
  const isDark = mounted && resolvedTheme === 'dark';

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };

    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, []);

  const runCommand = React.useCallback((command: () => unknown) => {
    setOpen(false);
    command();
  }, []);

  const navigateTo = React.useCallback(
    (href: string) => {
      runCommand(() => {
        startRouteProgress();
        router.push(href);
      });
    },
    [router, runCommand],
  );

  const visibleNavItems = React.useMemo(
    () => NAVIGATION_ITEMS.filter((item) => canAccessRoute(userRole, item.href)),
    [userRole],
  );

  const visibleQuickActions = React.useMemo(
    () => QUICK_ACTION_ITEMS.filter((item) => canAccessRoute(userRole, item.href)),
    [userRole],
  );

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Type a command, page, or action…" />
      <CommandList>
        <CommandEmpty>No matching pages or actions found.</CommandEmpty>

        {visibleNavItems.length > 0 && (
          <CommandGroup heading="Navigation">
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <CommandItem key={item.href} onSelect={() => navigateTo(item.href)}>
                  <Icon aria-hidden="true" />
                  <span>{item.label}</span>
                </CommandItem>
              );
            })}
          </CommandGroup>
        )}

        <CommandSeparator />

        <CommandGroup heading="Quick Actions">
          {visibleQuickActions.map((item) => {
            const Icon = item.icon;
            return (
              <CommandItem key={`${item.href}-${item.label}`} onSelect={() => navigateTo(item.href)}>
                <Icon aria-hidden="true" />
                <span>{item.label}</span>
              </CommandItem>
            );
          })}
          <CommandItem
            value="Toggle Light Dark Mode Theme Appearance"
            onSelect={() => runCommand(toggleTheme)}
          >
            {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
            <span>Toggle Light / Dark Mode</span>
            <CommandShortcut>{isDark ? 'Light' : 'Dark'}</CommandShortcut>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
