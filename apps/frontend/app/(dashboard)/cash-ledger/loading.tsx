import { KpiCardSkeleton, Skeleton, TableSkeleton } from '@/components/ui/skeleton';

export default function CashLedgerLoading() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-80" />
      </div>
      <KpiCardSkeleton count={4} />
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <TableSkeleton rows={6} columns={5} />
      </div>
    </div>
  );
}
