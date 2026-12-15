'use client';

import Link from 'next/link';
import { Banknote, Receipt } from 'lucide-react';

import { BankAccountsTab } from '@/app/(dashboard)/fees/components/bank-accounts-tab';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { useAuthStore } from '@/store/auth-store';
import { EmptyState } from '@/components/ui/empty-state';

export default function BankAccountsPage() {
  const user = useAuthStore((s) => s.user);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const effectiveBranchId = activeBranchId || user?.branchId || '';

  return (
    <div className="page-enter flex flex-col gap-6">
      <PageHeader
        title="Reference Bank Accounts"
        description="Track live credits from Fee Splits (025 Hostel & Mess, 023 Tuition, 017 Amenities), expenses, payroll debits, and manual balance reconciliations."
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/cash-ledger">
              <Banknote className="h-4 w-4 text-primary" aria-hidden="true" />
              Cash Ledger
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/fees">
              <Receipt className="h-4 w-4 text-primary" aria-hidden="true" />
              Fees &amp; Receipts
            </Link>
          </Button>
        </div>
      </PageHeader>

      {!effectiveBranchId ? (
        <EmptyState
          type="fees"
          title="Select a branch to view bank ledgers"
          description="Choose an active campus in the top bar to inspect passbook movements."
        />
      ) : (
        <BankAccountsTab enabled />
      )}
    </div>
  );
}
