import { Skeleton, TableSkeleton } from '@/components/ui/skeleton';

export default function MarksEntryLoading() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading exam marks entry">
      <div className="flex flex-col gap-3 border-b border-border/80 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-24 rounded-lg" />
          <Skeleton className="h-9 w-32 rounded-lg" />
        </div>
      </div>

      <Skeleton className="h-14 rounded-xl" />
      <TableSkeleton rows={8} columns={5} />
    </div>
  );
}
