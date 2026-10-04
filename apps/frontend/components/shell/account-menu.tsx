'use client';

import Link from 'next/link';
import { ChevronDown, LogOut } from 'lucide-react';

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
}

function roleLabel(role?: string) {
  return role?.toLowerCase().replaceAll('_', ' ') ?? 'Guest';
}

function initials(email?: string) {
  return email?.trim().charAt(0).toUpperCase() || 'U';
}

export function AccountMenu({ email, role, onLogout, compact = false }: AccountMenuProps) {
  const displayEmail = email ?? 'User';

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Open account menu for ${displayEmail}`}
          className={cn(
            'group flex min-h-9 items-center rounded-md text-left outline-none transition-[background-color,color] hover:bg-muted focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2',
            compact
              ? 'w-9 justify-center rounded-full'
              : 'w-full gap-2.5 px-2 py-1.5 group-data-[collapsible=icon]:w-9 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:rounded-full group-data-[collapsible=icon]:px-0'
          )}
        >
          <Avatar className={cn('shrink-0', compact ? 'h-8 w-8' : 'h-8 w-8')}>
            <AvatarImage src="" alt="" />
            <AvatarFallback className="bg-primary-subtle text-xs font-semibold text-primary-hover">
              {initials(email)}
            </AvatarFallback>
          </Avatar>
          {!compact && (
            <span className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
              <span className="block truncate text-xs font-medium leading-tight text-foreground">
                {displayEmail}
              </span>
              <span className="block truncate text-[10px] capitalize leading-tight text-content-muted">
                {roleLabel(role)}
              </span>
            </span>
          )}
          {!compact && <ChevronDown className="h-3.5 w-3.5 shrink-0 text-content-subtle group-data-[collapsible=icon]:hidden" aria-hidden="true" />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-56">
        <DropdownMenuLabel className="font-normal">
          <span className="block truncate text-sm text-foreground">{displayEmail}</span>
          <span className="mt-0.5 block text-xs capitalize text-content-muted">{roleLabel(role)}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings">Settings</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-destructive focus:bg-destructive-subtle focus:text-destructive"
          onClick={() => void onLogout()}
        >
          <LogOut className="mr-2 h-4 w-4" aria-hidden="true" />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
