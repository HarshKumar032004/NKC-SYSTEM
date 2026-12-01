'use client';

import Link from 'next/link';
import { ChevronDown, LogOut, Settings } from 'lucide-react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

interface AccountMenuProps {
  email?: string;
  role?: string;
  onLogout: () => void | Promise<void>;
  compact?: boolean;
  tone?: 'sidebar' | 'header';
}

function roleLabel(role?: string) {
  return role?.toLowerCase().replaceAll('_', ' ') ?? 'Guest';
}

function initials(email?: string) {
  return email?.trim().charAt(0).toUpperCase() || 'U';
}

export function AccountMenu({
  email,
  role,
  onLogout,
  compact = false,
  tone = compact ? 'header' : 'sidebar',
}: AccountMenuProps) {
  const displayEmail = email ?? 'User';
  const isSidebarTone = tone === 'sidebar';

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Open account menu for ${displayEmail}`}
          className={cn(
            'group flex min-h-9 items-center rounded-lg text-left outline-none transition-[background-color,color,border-color] duration-150 focus-visible:ring-2 focus-visible:ring-offset-2',
            isSidebarTone
              ? 'hover:bg-sidebar-accent focus-visible:ring-sidebar-ring focus-visible:ring-offset-sidebar'
              : 'hover:bg-muted/70 focus-visible:ring-ring focus-visible:ring-offset-background',
            compact
              ? 'w-9 justify-center rounded-full'
              : 'w-full gap-2.5 px-2 py-1.5 group-data-[collapsible=icon]:w-9 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:rounded-full group-data-[collapsible=icon]:px-0'
          )}
        >
          <Avatar className="h-8 w-8 shrink-0">
            <AvatarImage src="" alt="" />
            <AvatarFallback
              className={cn(
                'text-xs font-semibold',
                isSidebarTone
                  ? 'border border-sidebar-primary/30 bg-sidebar-primary/15 text-sidebar-primary'
                  : 'border border-primary/20 bg-primary-subtle text-primary'
              )}
            >
              {initials(email)}
            </AvatarFallback>
          </Avatar>
          {!compact && (
            <span className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
              <span
                className={cn(
                  'block truncate text-xs font-medium leading-tight',
                  isSidebarTone ? 'text-sidebar-accent-foreground' : 'text-foreground'
                )}
              >
                {displayEmail}
              </span>
              <span
                className={cn(
                  'block truncate text-[11px] capitalize leading-tight',
                  isSidebarTone ? 'text-sidebar-foreground/65' : 'text-muted-foreground'
                )}
              >
                {roleLabel(role)}
              </span>
            </span>
          )}
          {!compact && (
            <ChevronDown
              className={cn(
                'h-3.5 w-3.5 shrink-0 transition-colors group-data-[collapsible=icon]:hidden',
                isSidebarTone
                  ? 'text-sidebar-foreground/55 group-hover:text-sidebar-accent-foreground'
                  : 'text-muted-foreground group-hover:text-foreground'
              )}
              aria-hidden="true"
            />
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-56">
        <DropdownMenuLabel className="font-normal normal-case tracking-normal">
          <span className="block truncate text-sm font-medium text-foreground">{displayEmail}</span>
          <span className="mt-0.5 block text-xs capitalize text-muted-foreground">{roleLabel(role)}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-destructive focus:bg-destructive-subtle focus:text-destructive"
          onClick={() => void onLogout()}
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
