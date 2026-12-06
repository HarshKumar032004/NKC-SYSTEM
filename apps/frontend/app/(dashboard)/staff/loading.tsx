import { KpiCardSkeleton, Skeleton, TableSkeleton } from '@/components/ui/skeleton';

export default function StaffLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading staff access control">
      <div className="flex flex-col gap-3 border-b border-border/80 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-9 w-36 rounded-lg" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
      </div>

      <TableSkeleton rows={6} columns={6} />
    </div>
  );
}
