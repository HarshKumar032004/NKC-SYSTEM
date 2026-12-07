'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  Bell,
  FileText,
  IdCard,
  Moon,
  Sun,
  User,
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
import { canAccessRoute, SIDEBAR_MODULE_SPECS } from '@/lib/rbac';
import { getSidebarIcon } from '@/lib/sidebar-icons';
import { useAuthStore } from '@/store/auth-store';

interface PaletteRouteItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

const NAVIGATION_ITEMS: readonly PaletteRouteItem[] = [
  ...SIDEBAR_MODULE_SPECS.map((spec) => ({
    label: spec.name,
    href: spec.href,
    icon: getSidebarIcon(spec.iconKey),
  })),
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
              <CommandItem
                key={`${item.href}-${item.label}`}
                onSelect={() => navigateTo(item.href)}
              >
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
