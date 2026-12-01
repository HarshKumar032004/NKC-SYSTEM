import React from 'react';
import { cn } from '@/lib/utils';
import { Loader2 } from 'lucide-react';

interface LoadingProps {
  /** Type of loading indicator to show */
  variant?: 'page' | 'inline' | 'overlay' | 'card';
  text?: string;
  className?: string;
}

export function Loading({ variant = 'inline', text = 'Loading…', className }: LoadingProps) {
  if (variant === 'page') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className={cn('flex min-h-[60vh] w-full flex-col items-center justify-center gap-4', className)}
      >
        <div className="relative flex items-center justify-center">
          <div className="absolute inset-0 animate-pulse rounded-full bg-primary/20 blur-xl" />
          <div
            className="z-10 h-10 w-10 animate-spin rounded-full border-[3px] border-primary/20 border-t-primary shadow-xs"
            aria-hidden="true"
          />
        </div>
        <p className="animate-pulse text-sm font-medium tracking-wide text-muted-foreground">{text}</p>
      </div>
    );
  }

  if (variant === 'overlay') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className={cn('absolute inset-0 z-50 flex flex-col items-center justify-center gap-3 rounded-xl bg-card/85 backdrop-blur-sm', className)}
      >
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary/20 border-t-primary shadow-xs" aria-hidden="true" />
        {text && <p className="text-xs font-semibold tracking-wide text-foreground">{text}</p>}
      </div>
    );
  }

  if (variant === 'card') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className={cn('flex w-full flex-col items-center justify-center gap-3 rounded-xl border border-border bg-muted/40 p-12', className)}
      >
        <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-primary/20 border-t-primary shadow-xs" aria-hidden="true" />
        {text && <p className="text-xs font-medium text-muted-foreground">{text}</p>}
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn('flex items-center justify-center gap-2 text-muted-foreground', className)}
    >
      <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
      <span className="text-sm font-medium">{text}</span>
    </div>
  );
}
