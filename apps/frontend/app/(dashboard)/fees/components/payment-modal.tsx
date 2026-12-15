'use client';

import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Banknote,
  CheckCircle2,
  Download,
  FileCheck2,
  Globe,
  Package,
  Smartphone,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import * as z from 'zod';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { NumericInput } from '@/components/ui/numeric-input';
import { cn } from '@/lib/utils';

const PAYMENT_METHODS = [
  { value: 'CASH', label: 'Cash', hint: 'Counter receipt', icon: Banknote },
  { value: 'UPI', label: 'UPI', hint: 'QR / VPA transfer', icon: Smartphone },
  { value: 'CHEQUE', label: 'Cheque', hint: 'Bank clearing', icon: FileCheck2 },
  { value: 'ONLINE', label: 'Online', hint: 'NEFT / Netbanking', icon: Globe },
] as const;

const paymentSchema = z.object({
  amount: z
    .string()
    .trim()
    .refine((value) => {
      const parsed = Number.parseFloat(value);
      return Number.isFinite(parsed) && parsed > 0;
    }, 'Enter a valid payment amount greater than ₹0'),
  paymentMethod: z.enum(['CASH', 'UPI', 'CHEQUE', 'ONLINE']),
  referenceNumber: z.string().optional(),
});

type PaymentFormValues = z.infer<typeof paymentSchema>;

export interface InstallmentSummary {
  id: string;
  amountDue: number;
  amountPaid: number;
  dueDate: string;
  status: string;
  chargeType?: string | null;
  installmentNumber?: number | null;
  totalInstallments?: number | null;
  label?: string | null;
  baseAmount?: number | null;
  tuitionComponent?: number | null;
  hostelComponent?: number | null;
  messComponent?: number | null;
  discountPercent?: number | string | null;
  discountAmount?: number | null;
  feeStructure?: {
    id?: string;
    name: string;
    tuitionAmount?: number;
    hostelAmount?: number;
    messAmount?: number;
  } | null;
  inventoryIssuance?: {
    id: string;
    quantity: number;
    unitPrice: number;
    totalAmount: number;
    item?: { id: string; name: string; sku: string; category: string; unit: string } | null;
  } | null;
}

interface PaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  studentId: string;
  installment: InstallmentSummary | null;
}

export function PaymentModal({ isOpen, onClose, studentId, installment }: PaymentModalProps) {
  const queryClient = useQueryClient();
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [lastPaidPaise, setLastPaidPaise] = useState<number>(0);
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');

  const remainingPaise = installment ? Math.max(0, installment.amountDue - installment.amountPaid) : 0;

  const form = useForm<PaymentFormValues>({
    resolver: zodResolver(paymentSchema),
    defaultValues: {
      amount: '',
      paymentMethod: 'CASH',
      referenceNumber: '',
    },
  });

  const { reset } = form;
  const watchedAmountStr = form.watch('amount');
  const parsedEnteredRupees = Number.parseFloat(watchedAmountStr || '0');
  const enteredPaise =
    Number.isFinite(parsedEnteredRupees) && parsedEnteredRupees > 0
      ? Math.round(parsedEnteredRupees * 100)
      : 0;
  const remainingAfterPay = Math.max(0, remainingPaise - enteredPaise);
  const isPartialAmount = enteredPaise > 0 && enteredPaise < remainingPaise;

  useEffect(() => {
    if (isOpen) {
      setReceiptUrl(null);
      setLastPaidPaise(0);
      setIdempotencyKey(crypto.randomUUID());
      if (installment) {
        const duePaise = Math.max(0, installment.amountDue - installment.amountPaid);
        reset({
          amount: (duePaise / 100).toFixed(duePaise % 100 === 0 ? 0 : 2),
          paymentMethod: 'CASH',
          referenceNumber: '',
        });
      }
    }
  }, [isOpen, installment, reset]);

  const paymentMutation = useMutation({
    mutationFn: async (data: PaymentFormValues) => {
      if (!installment) {
        throw new Error('No installment selected');
      }
      const amountInCents = Math.round(Number.parseFloat(data.amount) * 100);
      const res = await apiClient.post(
        `/fees/student/${studentId}/installments/${installment.id}/pay`,
        {
          amount: amountInCents,
          paymentMethod: data.paymentMethod,
          referenceNumber: data.referenceNumber?.trim() || undefined,
        },
        {
          headers: {
            'Idempotency-Key': idempotencyKey,
          },
        },
      );
      return {
        paidPaise: amountInCents,
        response: res.data as { receipt?: { documentUrl?: string } },
      };
    },
    onSuccess: ({ paidPaise, response }) => {
      setLastPaidPaise(paidPaise);
      toast.success(
        paidPaise < remainingPaise
          ? 'Partial payment recorded and receipt generated.'
          : 'Full payment recorded and receipt generated.',
      );
      queryClient.invalidateQueries({ queryKey: ['student-ledger', studentId] });
      queryClient.invalidateQueries({ queryKey: ['fees-ledger'] });
      queryClient.invalidateQueries({ queryKey: ['fees-defaulters'] });
      queryClient.invalidateQueries({ queryKey: ['student', studentId] });
      queryClient.invalidateQueries({ queryKey: ['student-fines-complaints', studentId] });
      queryClient.invalidateQueries({ queryKey: ['student-audit-logs', studentId] });
      queryClient.invalidateQueries({ queryKey: ['inventory-issuances'] });
      queryClient.invalidateQueries({ queryKey: ['bank-accounts'] });
      queryClient.invalidateQueries({ queryKey: ['cash-ledger'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      if (response.receipt?.documentUrl) {
        setReceiptUrl(response.receipt.documentUrl);
      } else {
        onClose();
      }
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Payment processing failed.'));
    },
  });

  const onSubmit = (data: PaymentFormValues) => {
    const submittedPaise = Math.round(Number.parseFloat(data.amount) * 100);
    if (submittedPaise <= 0 || submittedPaise > remainingPaise) {
      form.setError('amount', {
        message: `Enter an amount up to the remaining balance (${formatCurrencyFromPaise(remainingPaise)}).`,
      });
      return;
    }
    paymentMutation.mutate(data);
  };

  if (!installment) return null;

  const isInventoryCharge = installment.chargeType === 'INVENTORY_ITEM';
  const titleText =
    installment.label || installment.feeStructure?.name || 'Fee Installment';

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !paymentMutation.isPending && onClose()}>
      <DialogContent className="w-[95vw] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isInventoryCharge && (
              <Package className="h-4 w-4 text-primary" aria-hidden="true" />
            )}
            Record Payment
          </DialogTitle>
          <DialogDescription>
            {titleText} · Partial or full installment settlement
          </DialogDescription>
        </DialogHeader>

        {receiptUrl ? (
          <div className="flex flex-col items-center justify-center gap-4 py-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-semibold text-foreground">Payment Recorded</h3>
              <p className="max-w-xs text-sm text-muted-foreground">
                <span className="numeric font-semibold text-foreground">
                  {formatCurrencyFromPaise(lastPaidPaise || remainingPaise)}
                </span>{' '}
                has been posted to the student ledger and your official PDF receipt is ready.
              </p>
            </div>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <Button variant="outline" onClick={onClose}>
                Close
              </Button>
              <Button asChild>
                <a href={receiptUrl} target="_blank" rel="noopener noreferrer">
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download Receipt
                </a>
              </Button>
            </div>
          </div>
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5 pt-1">
              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <FormLabel>Payment Amount (₹)</FormLabel>
                      <Badge variant={isPartialAmount ? 'warning' : 'primary'} className="text-[10px]">
                        {isPartialAmount ? 'Partial Settlement' : 'Full Settlement'}
                      </Badge>
                    </div>
                    <FormControl>
                      <div className="relative">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm font-semibold text-muted-foreground">
                          ₹
                        </span>
                        <NumericInput
                          allowDecimal
                          maxDecimals={2}
                          name={field.name}
                          ref={field.ref}
                          onBlur={field.onBlur}
                          value={field.value}
                          onValueChange={field.onChange}
                          className="pl-7 font-semibold text-foreground"
                        />
                      </div>
                    </FormControl>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() =>
                            form.setValue(
                              'amount',
                              (remainingPaise / 100).toFixed(remainingPaise % 100 === 0 ? 0 : 2),
                              { shouldValidate: true },
                            )
                          }
                        >
                          Full ({formatCurrencyFromPaise(remainingPaise)})
                        </Button>
                        {remainingPaise >= 200 && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => {
                              const halfPaise = Math.round(remainingPaise / 2);
                              form.setValue(
                                'amount',
                                (halfPaise / 100).toFixed(halfPaise % 100 === 0 ? 0 : 2),
                                { shouldValidate: true },
                              );
                            }}
                          >
                            50%
                          </Button>
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        Remaining after pay:{' '}
                        <strong className="numeric text-foreground">
                          {formatCurrencyFromPaise(remainingAfterPay)}
                        </strong>
                      </span>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="paymentMethod"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Payment Method <span className="text-destructive">*</span>
                    </FormLabel>
                    <div className="grid grid-cols-2 gap-2.5">
                      {PAYMENT_METHODS.map((method) => {
                        const Icon = method.icon;
                        const isSelected = field.value === method.value;
                        return (
                          <button
                            key={method.value}
                            type="button"
                            aria-pressed={isSelected}
                            disabled={paymentMutation.isPending}
                            onClick={() => field.onChange(method.value)}
                            className={cn(
                              'flex items-center gap-2.5 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              isSelected
                                ? 'border-primary bg-primary-subtle text-foreground shadow-xs'
                                : 'border-border bg-card text-muted-foreground hover:border-border-strong hover:text-foreground',
                            )}
                          >
                            <div
                              className={cn(
                                'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                                isSelected
                                  ? 'border-primary/30 bg-primary text-primary-foreground'
                                  : 'border-border bg-muted text-muted-foreground',
                              )}
                            >
                              <Icon className="h-4 w-4" aria-hidden="true" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-foreground">
                                {method.label}
                              </div>
                              <div className="truncate text-[11px] text-muted-foreground">
                                {method.hint}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="referenceNumber"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Reference Number (Optional)</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="UTR / Transaction ID / Cheque No."
                        className="numeric"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <DialogFooter className="border-t border-border pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={onClose}
                  disabled={paymentMutation.isPending}
                >
                  Cancel
                </Button>
                <Button type="submit" isLoading={paymentMutation.isPending}>
                  {paymentMutation.isPending ? 'Recording…' : 'Confirm Payment'}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}
