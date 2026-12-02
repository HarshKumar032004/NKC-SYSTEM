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
import { useTheme } from '@/components/theme/theme-provider';

export function CommandPalette() {
  const [open, setOpen] = React.useState(false);
  const router = useRouter();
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

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Type a command, page, or action…" />
      <CommandList>
        <CommandEmpty>No matching pages or actions found.</CommandEmpty>

        <CommandGroup heading="Navigation">
          <CommandItem onSelect={() => runCommand(() => router.push('/'))}>
            <LayoutDashboard aria-hidden="true" />
            <span>Dashboard</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/reports'))}>
            <Activity aria-hidden="true" />
            <span>Reports</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/admissions'))}>
            <GraduationCap aria-hidden="true" />
            <span>Admissions</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/students'))}>
            <Users aria-hidden="true" />
            <span>Students</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/attendance'))}>
            <CalendarCheck aria-hidden="true" />
            <span>Attendance</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/exams'))}>
            <ClipboardList aria-hidden="true" />
            <span>Exams</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/batches'))}>
            <Layers aria-hidden="true" />
            <span>Batches</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/sessions'))}>
            <CalendarRange aria-hidden="true" />
            <span>Academic Sessions</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/fees'))}>
            <IndianRupee aria-hidden="true" />
            <span>Fees &amp; Payments</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/timetable'))}>
            <Calendar aria-hidden="true" />
            <span>Timetable</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/rooms'))}>
            <DoorOpen aria-hidden="true" />
            <span>Rooms</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/operations/inventory'))}>
            <Package aria-hidden="true" />
            <span>Inventory</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/operations/id-cards'))}>
            <IdCard aria-hidden="true" />
            <span>ID Cards</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/branches'))}>
            <Building aria-hidden="true" />
            <span>Branches</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/staff'))}>
            <Users aria-hidden="true" />
            <span>Staff &amp; Access</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/hr'))}>
            <UserCheck aria-hidden="true" />
            <span>HR &amp; Payroll</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/hr/payroll'))}>
            <CreditCard aria-hidden="true" />
            <span>Payroll Runs</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/maintenance'))}>
            <Wrench aria-hidden="true" />
            <span>Maintenance</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/settings'))}>
            <Settings aria-hidden="true" />
            <span>Settings</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/settings/notifications'))}>
            <Bell aria-hidden="true" />
            <span>Notification Templates</span>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading="Quick Actions">
          <CommandItem onSelect={() => runCommand(() => router.push('/students/new'))}>
            <User aria-hidden="true" />
            <span>Add New Student</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/admissions'))}>
            <FileText aria-hidden="true" />
            <span>Create New Lead</span>
          </CommandItem>
          <CommandItem onSelect={() => runCommand(() => router.push('/maintenance'))}>
            <Wrench aria-hidden="true" />
            <span>Report Maintenance Issue</span>
          </CommandItem>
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
