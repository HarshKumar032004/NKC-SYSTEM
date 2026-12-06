import { KpiCardSkeleton, Skeleton, TableSkeleton } from '@/components/ui/skeleton';

export default function TeacherProfileLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading faculty profile">
      <div className="flex flex-col gap-3 border-b border-border/80 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
        <Skeleton className="h-9 w-32 rounded-lg" />
      </div>

      <Skeleton className="h-32 w-full rounded-xl" />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
      </div>

      <TableSkeleton rows={5} columns={5} />
    </div>
  );
}
