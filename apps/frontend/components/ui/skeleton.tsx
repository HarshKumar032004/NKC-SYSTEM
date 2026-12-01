import { cn } from "@/lib/utils"

function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn("skeleton-shimmer rounded-md", className)}
      {...props}
    />
  )
}

/** A full table skeleton with configurable rows/columns */
function TableSkeleton({ rows = 5, columns = 5 }: { rows?: number; columns?: number }) {
  return (
    <div className="w-full">
      <div className="flex gap-3 border-b border-border bg-muted/50 px-4 py-3" aria-hidden="true">
        {Array.from({ length: columns }).map((_, i) => (
          <Skeleton key={i} className="h-3.5 flex-1" style={{ maxWidth: i === 0 ? 80 : undefined }} />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <div key={rowIdx} className="flex gap-3 border-b border-border/80 px-4 py-3.5 last:border-0" aria-hidden="true">
          {Array.from({ length: columns }).map((_, colIdx) => (
            <div key={colIdx} className="flex-1">
              {colIdx === 1 ? (
                <div className="flex flex-col gap-1.5">
                  <Skeleton className="h-3.5 w-3/4" />
                  <Skeleton className="h-2.5 w-1/2" />
                </div>
              ) : (
                <Skeleton
                  className="h-3.5"
                  style={{
                    width: colIdx === 0 ? 28 : ['60%', '68%', '74%', '64%', '70%'][colIdx % 5],
                    maxWidth: colIdx === columns - 1 ? 80 : undefined,
                  }}
                />
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

const kpiColClassMap = new Map<number, string>([
  [1, "lg:grid-cols-1"],
  [2, "lg:grid-cols-2"],
  [3, "lg:grid-cols-3"],
  [4, "lg:grid-cols-4"],
  [5, "lg:grid-cols-5"],
  [6, "lg:grid-cols-6"],
])

/** A row of KPI card skeletons */
function KpiCardSkeleton({ count = 4 }: { count?: number }) {
  const lgCols = kpiColClassMap.get(count) ?? "lg:grid-cols-4"

  return (
    <div className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2", lgCols)}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-xl border border-border bg-card p-5 shadow-xs" aria-hidden="true">
          <div className="mb-3 flex items-center justify-between">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-5 w-16 rounded-md" />
          </div>
          <Skeleton className="mb-1.5 h-7 w-20" />
          <Skeleton className="h-3 w-32" />
        </div>
      ))}
    </div>
  )
}

/** Card body skeleton */
function CardBodySkeleton({ lines = 4 }: { lines?: number }) {
  return (
    <div className="space-y-3 p-1">
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="flex items-center justify-between border-b border-border/80 py-2 last:border-0">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-3.5 w-20" />
        </div>
      ))}
    </div>
  )
}

/** A page-level skeleton with page header + table */
function PageSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-3.5 w-56" />
        </div>
        <Skeleton className="h-9 w-28 rounded-md" />
      </div>
      <div className="flex gap-3">
        <Skeleton className="h-9 max-w-sm flex-1 rounded-md" />
        <Skeleton className="h-9 w-24 rounded-md" />
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs" aria-hidden="true">
        <TableSkeleton rows={7} columns={5} />
      </div>
    </div>
  )
}

export { Skeleton, TableSkeleton, KpiCardSkeleton, CardBodySkeleton, PageSkeleton }
