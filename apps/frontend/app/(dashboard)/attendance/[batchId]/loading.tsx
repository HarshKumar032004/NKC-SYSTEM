import { Skeleton, TableSkeleton } from '@/components/ui/skeleton';

export default function BatchAttendanceLoading() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading batch attendance register">
      <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-7 w-56" />
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Skeleton className="h-9 w-40 rounded-lg" />
            <Skeleton className="h-9 w-36 rounded-lg" />
            <Skeleton className="h-9 w-28 rounded-lg" />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {Array.from({ length: 5 }).map((_, idx) => (
          <Skeleton key={idx} className="h-16 rounded-xl" />
        ))}
      </div>

      <TableSkeleton rows={8} columns={4} />
    </div>
  );
}
