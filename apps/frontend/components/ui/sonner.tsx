'use client';

import * as React from 'react';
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
      toastOptions={{
        duration: 4000,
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
            'border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted',
        },
        ...props.toastOptions,
      }}
      {...props}
    />
  );
}
