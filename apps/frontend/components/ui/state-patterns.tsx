import React from 'react';
import { AlertTriangle, Loader2, Plus } from 'lucide-react';
import { Button } from './button';
import { cn } from '@/lib/utils';
import { Skeleton } from './skeleton';

export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  className,
}: {
  icon: React.ElementType;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}) {
  return (
    <div role="status" aria-live="polite" className={cn("flex flex-col items-center justify-center border border-dashed border-border rounded-lg bg-surface-muted px-4 py-12 text-center", className)}>
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
        <Icon className="h-6 w-6 text-content-subtle" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1 mb-5 max-w-sm text-sm text-content-muted">{description}</p>
      {actionLabel && onAction && (
        <Button onClick={onAction} size="sm">
          <Plus className="mr-2 h-4 w-4" />
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

export function ErrorState({
  title = "Failed to load",
  description = "There was an error fetching the data.",
  onRetry,
  className,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div role="alert" aria-live="assertive" className={cn("flex flex-col items-center justify-center border border-dashed border-destructive/25 rounded-lg bg-destructive-subtle px-4 py-12 text-center", className)}>
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
        <AlertTriangle className="h-6 w-6 text-destructive" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1 mb-5 max-w-sm text-sm text-content-muted">{description}</p>
      {onRetry && (
        <Button onClick={onRetry} variant="outline" size="sm">
          Try again
        </Button>
      )}
    </div>
  );
}

export function LoadingState({
  type = "card",
  count = 1,
  className,
}: {
  type?: "card" | "table" | "list";
  count?: number;
  className?: string;
}) {
  if (type === "table") {
    return (
      <div role="status" aria-live="polite" aria-busy="true" className={cn("space-y-4", className)}>
        <Skeleton className="h-10 w-full rounded-md" />
        {Array.from({ length: count }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full rounded-md" />
        ))}
      </div>
    );
  }

  if (type === "card") {
    return (
      <div role="status" aria-live="polite" aria-busy="true" className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-4", className)}>
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="space-y-3 rounded-lg border border-border bg-surface p-4">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-8 w-3/4" />
            <Skeleton className="h-4 w-1/3" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div role="status" aria-live="polite" aria-busy="true" className={cn("space-y-3", className)}>
      {Array.from({ length: count }).map((_, i) => (
        <Skeleton key={i} className="h-20 w-full rounded-xl" />
      ))}
    </div>
  );
}
