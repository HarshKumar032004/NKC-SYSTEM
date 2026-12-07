import { KpiCardSkeleton, TableSkeleton } from '@/components/ui/skeleton';

export default function EmployeesLoading() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-4">
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
        <KpiCardSkeleton />
      </div>
      <TableSkeleton rows={8} columns={6} />
    </div>
  );
}
