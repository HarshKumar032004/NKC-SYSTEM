import { Skeleton } from '@/components/ui/skeleton';

export default function IdCardsLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading ID card studio">
      <div className="flex flex-col gap-3 border-b border-border/80 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-7 w-52" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
        <Skeleton className="h-9 w-40 rounded-lg" />
      </div>

      <Skeleton className="h-14 rounded-xl" />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, idx) => (
          <Skeleton key={idx} className="h-48 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
