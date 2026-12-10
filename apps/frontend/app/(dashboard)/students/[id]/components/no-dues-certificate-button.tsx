'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpRight,
  FileCheck2,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';

function formatDueDate(value?: string | null) {
  if (!value) return 'N/A';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { NoDuesEligibilitySummary } from '@nkc/shared-types';

interface NoDuesCertificateButtonProps {
  studentId: string;
  enrollmentNumber?: string;
  size?: 'sm' | 'default';
  variant?: 'outline' | 'default';
  className?: string;
}

export function NoDuesCertificateButton({
  studentId,
  enrollmentNumber,
  size = 'sm',
  variant = 'outline',
  className,
}: NoDuesCertificateButtonProps) {
  const queryClient = useQueryClient();
  const [isChecking, setIsChecking] = useState(false);
  const [blockedSummary, setBlockedSummary] = useState<NoDuesEligibilitySummary | null>(null);

  const handleClick = async () => {
    try {
      setIsChecking(true);
      const eligRes = await apiClient.get<NoDuesEligibilitySummary>(
        `/students/${studentId}/no-dues-eligibility`,
      );
      const summary = eligRes.data;

      if (!summary.eligible) {
        setBlockedSummary(summary);
        return;
      }

      const pdfRes = await apiClient.get(`/students/${studentId}/no-dues-certificate`, {
        responseType: 'blob',
      });
      const blob = new Blob([pdfRes.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const safeFileSuffix = (summary.enrollmentNumber || enrollmentNumber || studentId).replace(
        /[^a-zA-Z0-9_-]/g,
        '_',
      );
      link.href = url;
      link.setAttribute('download', `no_dues_${safeFileSuffix}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);

      toast.success('No-Dues Clearance Certificate PDF downloaded.');
      void queryClient.invalidateQueries({ queryKey: ['student', studentId] });
      void queryClient.invalidateQueries({ queryKey: ['student-audit-logs', studentId] });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to generate No-Dues Certificate right now.'));
    } finally {
      setIsChecking(false);
    }
  };

  const breakdownItems = blockedSummary
    ? [
        { label: 'Tuition Dues', amount: blockedSummary.breakdown.tuitionPending },
        { label: 'Hostel Dues', amount: blockedSummary.breakdown.hostelPending },
        { label: 'Mess Dues', amount: blockedSummary.breakdown.messPending },
        { label: 'Inventory Dues', amount: blockedSummary.breakdown.inventoryPending },
        { label: 'Fine Penalties', amount: blockedSummary.breakdown.finePending },
        { label: 'Other Charges', amount: blockedSummary.breakdown.otherPending },
      ].filter((item) => item.amount > 0)
    : [];

  return (
    <>
      <Button
        type="button"
        size={size}
        variant={variant}
        onClick={handleClick}
        disabled={isChecking}
        className={className}
      >
        {isChecking ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <FileCheck2 className="h-4 w-4 text-primary" aria-hidden="true" />
        )}
        {isChecking ? 'Checking Dues…' : 'No-Dues PDF'}
      </Button>

      <Dialog
        open={Boolean(blockedSummary)}
        onOpenChange={(open) => {
          if (!open) setBlockedSummary(null);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-700 dark:text-rose-400">
              <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
              Pending Dues Block No-Dues Certificate
            </DialogTitle>
            <DialogDescription>
              All fee installments, hostel/mess dues, inventory charges, and fines across every
              academic session must be settled or waived before issuing clearance.
            </DialogDescription>
          </DialogHeader>

          {blockedSummary && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/25 bg-rose-500/10 p-3.5">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-rose-800 dark:text-rose-300">
                    Total Pending Balance
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {blockedSummary.studentName} ({blockedSummary.enrollmentNumber})
                  </p>
                </div>
                <p className="numeric text-xl font-bold text-rose-700 dark:text-rose-300">
                  {formatCurrencyFromPaise(blockedSummary.totalPendingDues)}
                </p>
              </div>

              {breakdownItems.length > 0 && (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {breakdownItems.map((item) => (
                    <div
                      key={item.label}
                      className="rounded-lg border border-border bg-muted/40 px-3 py-2"
                    >
                      <p className="text-[11px] font-medium text-muted-foreground">{item.label}</p>
                      <p className="numeric mt-0.5 text-sm font-semibold text-foreground">
                        {formatCurrencyFromPaise(item.amount)}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {blockedSummary.bySession.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground">By session:</span>
                  {blockedSummary.bySession.map((sess) => (
                    <Badge key={sess.sessionName} variant="warning" className="numeric">
                      {sess.sessionName}: {formatCurrencyFromPaise(sess.pendingAmount)}
                    </Badge>
                  ))}
                </div>
              )}

              <div className="max-h-56 overflow-y-auto rounded-lg border border-border">
                <div className="divide-y divide-border/80">
                  {blockedSummary.unpaidItems.map((item) => (
                    <div
                      key={item.installmentId}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">{item.label}</p>
                        <p className="numeric mt-0.5 text-xs text-muted-foreground">
                          {item.sessionName} · Due {formatDueDate(item.dueDate)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <StatusBadge status={item.status} />
                        <span className="numeric font-semibold text-rose-700 dark:text-rose-300">
                          {formatCurrencyFromPaise(item.remainingDue)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:justify-between">
            <Button type="button" variant="outline" onClick={() => setBlockedSummary(null)}>
              Close
            </Button>
            <Button type="button" asChild>
              <Link href={`/fees/${studentId}`}>
                Open Fee Ledger &amp; Collect Dues
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
