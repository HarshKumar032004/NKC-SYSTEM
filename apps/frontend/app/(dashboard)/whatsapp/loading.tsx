import { KpiCardSkeleton, TableSkeleton } from '@/components/ui/skeleton';

export default function WhatsappLoading() {
  return (
    <div className="flex flex-col gap-6">
      <div className="space-y-2">
        <div className="h-7 w-48 animate-pulse rounded-md bg-muted" />
        <div className="h-4 w-80 animate-pulse rounded-md bg-muted" />
      </div>
      <KpiCardSkeleton count={4} />
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <TableSkeleton rows={6} columns={5} />
      </div>
    </div>
  );
}
