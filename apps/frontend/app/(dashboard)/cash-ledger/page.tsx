'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Landmark, Plus, Receipt } from 'lucide-react';

import { useAuthStore } from '@/store/auth-store';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { CashLedgerView } from './components/cash-ledger-view';
import { CashTransactionDialog } from './components/cash-transaction-dialog';

export default function CashLedgerPage() {
  const user = useAuthStore((s) => s.user);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const effectiveBranchId = activeBranchId || user?.branchId || '';
  const canEdit =
    user?.role === 'SUPER_ADMIN' ||
    user?.role === 'BRANCH_ADMIN' ||
    user?.role === 'ACCOUNTANT' ||
    user?.role === 'STAFF';

  const [createOpen, setCreateOpen] = useState(false);

  return (
    <div className="page-enter flex flex-col gap-6">
      <PageHeader
        title="Cash Ledger &amp; Cash Book"
        description="Track every cash fee receipt, bank deposit, cash expense, and petty cash payout with audited edit history."
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/bank-accounts">
              <Landmark className="h-4 w-4 text-primary" aria-hidden="true" />
              Bank Accounts
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/fees">
              <Receipt className="h-4 w-4 text-primary" aria-hidden="true" />
              Fees &amp; Receipts
            </Link>
          </Button>
          {canEdit && effectiveBranchId && (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Record Cash Entry
            </Button>
          )}
        </div>
      </PageHeader>

      {!effectiveBranchId ? (
        <EmptyState
          type="fees"
          title="Select a branch to view the Cash Ledger"
          description="Choose a campus in the header bar to inspect cash inflows, deposits, and payouts."
        />
      ) : (
        <CashLedgerView enabled hideHeaderActions />
      )}

      <CashTransactionDialog
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        editingEntry={null}
      />
    </div>
  );
}
