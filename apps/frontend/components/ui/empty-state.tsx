'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import {
  GraduationCap, CreditCard, ClipboardList, CalendarCheck, Users,
  Bell, Package, FileText, Search, WifiOff, Lock, AlertTriangle,
  RefreshCw, Plus,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

type EmptyStateType =
  | 'students' | 'exams' | 'fees' | 'attendance' | 'staff'
  | 'notices' | 'inventory' | 'documents' | 'search' | 'offline'
  | 'permission' | 'error' | 'generic';

const emptyConfig = new Map<
  EmptyStateType,
  {
    icon: React.ElementType;
    title: string;
    description: string;
    iconBg: string;
    iconColor: string;
  }
>([
  ['students',   { icon: GraduationCap, title: 'No students yet',          description: 'Add your first student to get started.',            iconBg: 'bg-primary-subtle border-primary/20',     iconColor: 'text-primary' }],
  ['exams',      { icon: ClipboardList, title: 'No exams scheduled',       description: 'Schedule an exam to manage grading and results.',   iconBg: 'bg-primary-subtle border-primary/20',     iconColor: 'text-primary' }],
  ['fees',       { icon: CreditCard,    title: 'No fee records',           description: 'Fee invoices will appear here once generated.',     iconBg: 'bg-success-subtle border-success/20',     iconColor: 'text-success' }],
  ['attendance', { icon: CalendarCheck, title: 'No attendance records',    description: 'Select a date and batch to mark attendance.',       iconBg: 'bg-info-subtle border-info/20',           iconColor: 'text-info' }],
  ['staff',      { icon: Users,         title: 'No staff members',         description: 'Invite staff members to give them access.',         iconBg: 'bg-primary-subtle border-primary/20',     iconColor: 'text-primary' }],
  ['notices',    { icon: Bell,          title: 'No active notices',        description: 'Post a notice to inform your staff and students.',  iconBg: 'bg-warning-subtle border-warning/20',     iconColor: 'text-warning' }],
  ['inventory',  { icon: Package,       title: 'No inventory items',       description: 'Add items to track your inventory.',                iconBg: 'bg-muted border-border',                  iconColor: 'text-muted-foreground' }],
  ['documents',  { icon: FileText,      title: 'No documents uploaded',    description: 'Upload documents to keep them secure.',             iconBg: 'bg-muted border-border',                  iconColor: 'text-muted-foreground' }],
  ['search',     { icon: Search,        title: 'No results found',         description: 'Try adjusting your search or filter criteria.',     iconBg: 'bg-muted border-border',                  iconColor: 'text-muted-foreground' }],
  ['offline',    { icon: WifiOff,       title: "You're offline",           description: 'Check your internet connection and try again.',     iconBg: 'bg-muted border-border',                  iconColor: 'text-muted-foreground' }],
  ['permission', { icon: Lock,          title: 'Access denied',            description: "You don't have permission to view this section.",   iconBg: 'bg-warning-subtle border-warning/20',     iconColor: 'text-warning' }],
  ['error',      { icon: AlertTriangle, title: 'Something went wrong',     description: 'There was an error loading the data.',              iconBg: 'bg-destructive-subtle border-destructive/20', iconColor: 'text-destructive' }],
  ['generic',    { icon: FileText,      title: 'Nothing here yet',         description: "Content will appear here once it's created.",       iconBg: 'bg-muted border-border',                  iconColor: 'text-muted-foreground' }],
]);

interface EmptyStateProps {
  type?: EmptyStateType;
  title?: string;
  description?: string;
  action?: {
    label: string;
    onClick?: () => void;
    href?: string;
    icon?: React.ReactNode;
  };
  retry?: () => void;
  className?: string;
}

export function EmptyState({
  type = 'generic',
  title,
  description,
  action,
  retry,
  className,
}: EmptyStateProps) {
  const config = emptyConfig.get(type) ?? emptyConfig.get('generic')!;
  const Icon = config.icon;
  const finalTitle = title ?? config.title;
  const finalDesc = description ?? config.description;
  const isError = type === 'error';

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center px-6 py-16 text-center',
        className
      )}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
    >
      <div
        className={cn(
          'mb-4 flex h-12 w-12 items-center justify-center rounded-xl border',
          config.iconBg
        )}
      >
        <Icon className={cn('h-5 w-5', config.iconColor)} aria-hidden="true" />
      </div>

      <h3 className="mb-1 text-sm font-semibold text-foreground">{finalTitle}</h3>
      <p className="mb-5 max-w-xs text-sm leading-relaxed text-muted-foreground">{finalDesc}</p>

      <div className="flex items-center gap-2">
        {retry && (
          <Button variant="outline" size="sm" onClick={retry}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Try again
          </Button>
        )}
        {action && (
          <Button
            size="sm"
            onClick={action.onClick}
            asChild={!!action.href}
          >
            {action.href ? (
              <a href={action.href}>
                {action.icon ?? <Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                {action.label}
              </a>
            ) : (
              <>
                {action.icon ?? <Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                {action.label}
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
