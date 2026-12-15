import { KpiCardSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function BankAccountsLoading() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-80" />
      </div>
      <KpiCardSkeleton count={3} />
    </div>
  );
}
