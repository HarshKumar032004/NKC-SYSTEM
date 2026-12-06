import { KpiCardSkeleton, Skeleton, TableSkeleton } from '@/components/ui/skeleton';

export default function ExamResultsLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading exam results">
      <div className="flex flex-col gap-3 border-b border-border/80 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-32 rounded-lg" />
          <Skeleton className="h-9 w-32 rounded-lg" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Skeleton className="h-[360px] rounded-xl lg:col-span-1" />
        <div className="overflow-hidden rounded-xl border border-border bg-card lg:col-span-2">
          <TableSkeleton rows={6} columns={5} />
        </div>
      </div>
    </div>
  );
}
