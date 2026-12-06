import { KpiCardSkeleton, Skeleton, TableSkeleton } from '@/components/ui/skeleton';

export default function StudentFeeLedgerLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading student fee ledger">
      <div className="flex flex-col gap-3 border-b border-border/80 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-28 rounded-lg" />
          <Skeleton className="h-9 w-36 rounded-lg" />
        </div>
      </div>

      <Skeleton className="h-32 w-full rounded-xl" />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Skeleton className="h-80 rounded-xl lg:col-span-5" />
        <div className="overflow-hidden rounded-xl border border-border bg-card lg:col-span-7">
          <TableSkeleton rows={5} columns={4} />
        </div>
      </div>
    </div>
  );
}
