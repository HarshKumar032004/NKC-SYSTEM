'use client';

import * as React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { Toaster as Sonner } from 'sonner';
import { useTheme } from '@/components/theme/theme-provider';

type ToasterProps = React.ComponentProps<typeof Sonner>;

export function Toaster({ ...props }: ToasterProps) {
  const { resolvedTheme, mounted } = useTheme();

  return (
    <Sonner
      theme={mounted ? resolvedTheme : 'light'}
      position="bottom-right"
      richColors
      closeButton
      className="toaster group"
      icons={{
        success: (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        ),
        error: (
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
        ),
        warning: (
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        ),
        info: (
          <Info className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
        ),
        ...props.icons,
      }}
      toastOptions={{
        duration: 4500,
        classNames: {
          toast:
            'group toast font-sans rounded-xl border border-border bg-surface-elevated text-foreground shadow-md',
          title: 'text-sm font-semibold text-foreground',
          description: 'text-xs text-muted-foreground',
          actionButton:
            'bg-primary text-primary-foreground hover:bg-primary-hover rounded-md text-xs font-medium px-2.5 py-1.5',
          cancelButton:
            'bg-muted text-muted-foreground hover:bg-secondary rounded-md text-xs font-medium px-2.5 py-1.5',
          closeButton:
            'border-border bg-surface-elevated text-foreground/80 hover:text-foreground hover:bg-muted',
        },
        ...props.toastOptions,
      }}
      {...props}
    />
  );
}
