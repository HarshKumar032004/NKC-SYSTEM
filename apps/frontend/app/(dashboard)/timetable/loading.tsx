import { Skeleton } from '@/components/ui/skeleton';

export default function TimetableLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading weekly timetable">
      <div className="flex flex-col gap-3 border-b border-border/80 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-7 w-44" />
          <Skeleton className="h-4 w-72" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-36 rounded-lg" />
          <Skeleton className="h-9 w-32 rounded-lg" />
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <Skeleton className="h-9 w-44 rounded-lg" />
          <Skeleton className="h-9 w-44 rounded-lg" />
          <Skeleton className="h-9 w-44 rounded-lg" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, dayIdx) => (
          <div key={dayIdx} className="space-y-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
            <Skeleton className="h-5 w-24" />
            {Array.from({ length: 3 }).map((__, slotIdx) => (
              <div key={slotIdx} className="space-y-2 rounded-lg border border-border/70 bg-muted/35 p-3">
                <Skeleton className="h-3.5 w-20" />
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3 w-24" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
