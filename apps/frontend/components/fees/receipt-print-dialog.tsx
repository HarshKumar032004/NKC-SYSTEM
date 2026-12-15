'use client';

import { useState } from 'react';
import { Download, Printer, Receipt } from 'lucide-react';
import { toast } from 'sonner';

import { openAuthenticatedPdf } from '@/lib/api/download-pdf';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function twoDigitWords(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES.at(n) ?? '';
  const ten = Math.floor(n / 10);
  const one = n % 10;
  const tenWord = TENS.at(ten) ?? '';
  const oneWord = ONES.at(one) ?? '';
  return one ? `${tenWord} ${oneWord}` : tenWord;
}

function threeDigitWords(n: number): string {
  if (n === 0) return '';
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const hundredsWord = ONES.at(hundreds) ?? '';
  if (hundreds && rest) return `${hundredsWord} Hundred ${twoDigitWords(rest)}`;
  if (hundreds) return `${hundredsWord} Hundred`;
  return twoDigitWords(rest);
}

function toIndianRupeesWords(paiseAmount: number): string {
  const safePaise = Math.max(0, Math.round(paiseAmount || 0));
  const rupees = Math.floor(safePaise / 100);
  const paise = safePaise % 100;
  if (rupees === 0 && paise === 0) return 'Zero Only';

  let rem = rupees;
  const parts: string[] = [];
  const crore = Math.floor(rem / 10_000_000);
  rem %= 10_000_000;
  if (crore > 0) parts.push(`${threeDigitWords(crore)} Crore`);

  const lakh = Math.floor(rem / 100_000);
  rem %= 100_000;
  if (lakh > 0) parts.push(`${twoDigitWords(lakh)} Lakh`);

  const thousand = Math.floor(rem / 1_000);
  rem %= 1_000;
  if (thousand > 0) parts.push(`${twoDigitWords(thousand)} Thousand`);

  if (rem > 0) parts.push(threeDigitWords(rem));

  const rupeeStr = parts.join(' ').trim();
  if (paise > 0) {
    return rupeeStr
      ? `${rupeeStr} and ${twoDigitWords(paise)} Paise Only`
      : `${twoDigitWords(paise)} Paise Only`;
  }
  return `${rupeeStr} Only`;
}

function formatDateDmy(value?: string | Date | null): string {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const day = String(d.getUTCDate()).padStart(2, '0');
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const year = d.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

export interface PrintableReceiptData {
  receiptId?: string | null;
  receiptNumber: string;
  receiptDate: string;
  transactionDate?: string | null;
  branchName: string;
  branchAcademicLevel?: string | null;
  branchAddress?: string | null;
  branchPhone?: string | null;
  receivedFrom: string;
  studentName: string;
  enrollmentNumber: string;
  rollNumber?: string | null;
  batchName?: string | null;
  sessionName?: string | null;
  address?: string | null;
  totalAmountPaise: number;
  paymentMode: string;
  utrChequeNumbers?: string | null;
  splits: Array<{
    feeHead: string;
    amount: number;
    accountNumber?: string | null;
    accountLabel?: string | null;
    utrNumber?: string | null;
  }>;
  remainingTuitionFee: number;
  remainingHostelFee: number;
  remainingMessFee: number;
  remainingOtherFee: number;
  remainingHostelMessTillPresentMonth?: number;
  remainingOtherFeeTillPresentMonth?: number;
  collectedByName?: string | null;
  remarks?: string | null;
}

function ReceiptCopyCard({
  data,
  copyLabel,
}: {
  data: PrintableReceiptData;
  copyLabel: 'PARENT / STUDENT COPY' | 'INSTITUTE / OFFICE COPY';
}) {
  const headTotals = { TUITION: 0, HOSTEL: 0, MESS: 0, OTHER: 0 };
  const accounts = new Set<string>();
  const utrs = new Set<string>();

  for (const s of data.splits) {
    const amt = Math.max(0, Math.round(s.amount || 0));
    if (s.feeHead === 'TUITION') headTotals.TUITION += amt;
    else if (s.feeHead === 'HOSTEL') headTotals.HOSTEL += amt;
    else if (s.feeHead === 'MESS') headTotals.MESS += amt;
    else headTotals.OTHER += amt;

    if (s.accountNumber) {
      const suffix =
        s.accountNumber.length > 5 ? `...${s.accountNumber.slice(-5)}` : s.accountNumber;
      accounts.add(`${s.feeHead} A/C ${suffix}`);
    }
    if (s.utrNumber?.trim()) utrs.add(s.utrNumber.trim());
  }

  const splitSum =
    headTotals.TUITION + headTotals.HOSTEL + headTotals.MESS + headTotals.OTHER;
  if (splitSum === 0 && data.totalAmountPaise > 0) {
    headTotals.TUITION = data.totalAmountPaise;
  }

  const effectiveUtr =
    data.utrChequeNumbers?.trim() || (utrs.size > 0 ? Array.from(utrs).join(', ') : '—');
  const levelLabel =
    data.branchAcademicLevel === 'JUNIOR'
      ? 'Junior Branch'
      : data.branchAcademicLevel === 'SENIOR'
        ? 'Senior Branch'
        : null;
  const branchHeaderLine = [
    levelLabel && !data.branchName.toLowerCase().includes(levelLabel.toLowerCase())
      ? `${data.branchName} (${levelLabel})`
      : data.branchName,
    data.branchAddress,
    data.branchPhone ? `Tel: ${data.branchPhone}` : null,
  ]
    .filter(Boolean)
    .join('  •  ');

  const mode = (data.paymentMode || '').toUpperCase();
  const hmTill =
    data.remainingHostelMessTillPresentMonth ??
    data.remainingHostelFee + data.remainingMessFee;
  const otherTill = data.remainingOtherFeeTillPresentMonth ?? data.remainingOtherFee;

  const CheckBox = ({ checked, label, extra }: { checked: boolean; label: string; extra?: string }) => (
    <div className="flex items-center justify-between gap-2 text-[10.5px] leading-tight">
      <div className="flex items-center gap-1.5">
        <span
          className={`inline-flex h-3 w-3 shrink-0 items-center justify-center border text-[8px] font-bold ${
            checked
              ? 'border-[#065F46] bg-[#065F46] text-white'
              : 'border-slate-400 bg-white text-transparent'
          }`}
        >
          ✓
        </span>
        <span className={checked ? 'font-bold text-slate-900' : 'text-slate-700'}>{label}</span>
      </div>
      {extra !== undefined && (
        <span className="font-mono text-[10px] font-semibold text-slate-800">{extra}</span>
      )}
    </div>
  );

  return (
    <div className="rounded border-2 border-[#064E3B] bg-white p-2.5 text-slate-900">
      {/* Banner */}
      <div className="relative flex items-center justify-center bg-[#064E3B] px-3 py-1 text-white">
        <span className="text-xs font-bold tracking-[0.14em]">MONEY RECEIPT</span>
        <span className="absolute right-2.5 text-[9px] font-semibold tracking-wide text-emerald-100">
          {copyLabel}
        </span>
      </div>

      {/* Header */}
      <div className="mt-1.5 flex items-center gap-3 border-b border-slate-200 pb-1.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-[#065F46] bg-emerald-50 text-[10px] font-extrabold text-[#064E3B]">
          NKC
        </div>
        <div className="min-w-0 flex-1 text-center">
          <div className="text-sm font-extrabold tracking-wide text-slate-900">
            NAVODAYA KNOWLEDGE CITY
          </div>
          <div className="text-[10px] font-bold tracking-wider text-[#065F46]">
            An Institute of IIT | JEE | NEET
          </div>
          <div className="truncate text-[9.5px] text-slate-600">{branchHeaderLine}</div>
        </div>
      </div>

      {/* Meta Strip */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border border-slate-300 bg-slate-50 px-2.5 py-1 text-[10px]">
        <span>
          <strong className="text-slate-700">Branch:</strong>{' '}
          <strong className="text-slate-900">
            {data.branchName}
            {levelLabel && !data.branchName.toLowerCase().includes(levelLabel.toLowerCase())
              ? ` (${data.branchAcademicLevel === 'JUNIOR' ? 'Junior' : 'Senior'})`
              : ''}
          </strong>
        </span>
        <span>
          <strong className="text-slate-700">Receipt No.:</strong>{' '}
          <strong className="font-mono text-[#065F46]">{data.receiptNumber}</strong>
        </span>
        <span className="font-mono font-semibold text-slate-800">
          Date: {formatDateDmy(data.receiptDate)}
          {data.transactionDate ? `  |  TX-Date: ${formatDateDmy(data.transactionDate)}` : ''}
        </span>
      </div>

      {/* Payer & Student Lines */}
      <div className="mt-1.5 space-y-1 text-[10.5px]">
        <div className="border-b border-slate-200 pb-0.5">
          <span className="text-slate-600">Received with thanks from: </span>
          <strong className="text-slate-900">{data.receivedFrom || data.studentName}</strong>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-0.5">
          <span>
            <span className="text-slate-600">Student Name: </span>
            <strong className="text-slate-900">
              {data.studentName} ({data.enrollmentNumber}
              {data.rollNumber ? ` / Roll ${data.rollNumber}` : ''})
            </strong>
          </span>
          <span>
            <span className="text-slate-600">Batch: </span>
            <strong className="text-slate-900">
              {[data.batchName, data.sessionName ? `(${data.sessionName})` : null]
                .filter(Boolean)
                .join(' ') || '—'}
            </strong>
          </span>
        </div>
        <div className="truncate border-b border-slate-200 pb-0.5">
          <span className="text-slate-600">Address: </span>
          <strong className="text-slate-900">{data.address || '—'}</strong>
        </div>
        <div className="border-b border-slate-200 pb-0.5">
          <span className="text-slate-600">The sum of Rupees: </span>
          <strong className="text-slate-900">{toIndianRupeesWords(data.totalAmountPaise)}</strong>
        </div>
      </div>

      {/* 3-Column Allocation Grid */}
      <div className="mt-1.5 grid grid-cols-12 border border-slate-300">
        <div className="col-span-3 space-y-1 border-r border-slate-300 p-1.5">
          <div className="text-[8.5px] font-bold uppercase text-slate-600">Payment Mode</div>
          <CheckBox checked={mode === 'CHEQUE'} label="Cheque" />
          <CheckBox checked={mode === 'CASH'} label="Cash" />
          <CheckBox
            checked={mode === 'ONLINE' || mode === 'UPI' || mode === 'BANK_TRANSFER'}
            label="Online / UPI"
          />
          <CheckBox checked={mode === 'SWAP_MACHINE' || mode === 'CARD'} label="Swap Machine" />
        </div>

        <div className="col-span-5 space-y-1 border-r border-slate-300 p-1.5">
          <div className="text-[8.5px] font-bold uppercase text-slate-600">
            Fee Allocation Heads
          </div>
          <CheckBox
            checked={headTotals.TUITION > 0}
            label="Tuition fee"
            extra={headTotals.TUITION > 0 ? formatCurrencyFromPaise(headTotals.TUITION) : '—'}
          />
          <CheckBox
            checked={headTotals.HOSTEL > 0}
            label="Hostel fee"
            extra={headTotals.HOSTEL > 0 ? formatCurrencyFromPaise(headTotals.HOSTEL) : '—'}
          />
          <CheckBox
            checked={headTotals.MESS > 0}
            label="Mess fee"
            extra={headTotals.MESS > 0 ? formatCurrencyFromPaise(headTotals.MESS) : '—'}
          />
          <CheckBox
            checked={headTotals.OTHER > 0}
            label="Other / Amenities"
            extra={headTotals.OTHER > 0 ? formatCurrencyFromPaise(headTotals.OTHER) : '—'}
          />
        </div>

        <div className="col-span-4 flex flex-col justify-between p-1.5">
          <div className="border border-[#065F46] bg-emerald-50 py-1 text-center font-mono text-sm font-extrabold text-[#064E3B]">
            {formatCurrencyFromPaise(data.totalAmountPaise)}
          </div>
          <div className="mt-1">
            <div className="text-[8px] font-bold uppercase text-slate-600">
              UTR / Cheque Number(s)
            </div>
            <div className="truncate font-mono text-[9.5px] font-semibold text-slate-900">
              {effectiveUtr}
            </div>
            {accounts.size > 0 && (
              <div className="truncate text-[8.5px] text-slate-600">
                {Array.from(accounts).join(' | ')}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Footer Strip */}
      <div className="mt-1.5 grid grid-cols-12 border border-slate-300 p-1.5 text-[9.5px]">
        <div className="col-span-3 rounded bg-amber-50 p-1.5 text-amber-900">
          <div className="font-bold">Note:- Fee paid is not refundable.</div>
          {data.remarks?.trim() && (
            <div className="mt-0.5 line-clamp-2 text-[8.5px]">
              Remarks: {data.remarks.trim()}
            </div>
          )}
        </div>

        <div className="col-span-6 space-y-0.5 px-2.5">
          <div className="text-[8.5px] font-bold uppercase text-slate-700">
            Remaining Balance After This Receipt
          </div>
          <div className="grid grid-cols-2 gap-x-2 text-[9px] text-slate-800">
            <span>Rem. Tuition: {formatCurrencyFromPaise(data.remainingTuitionFee)}</span>
            <span>Rem. Hostel: {formatCurrencyFromPaise(data.remainingHostelFee)}</span>
            <span>Rem. Mess: {formatCurrencyFromPaise(data.remainingMessFee)}</span>
            <span>Rem. Other: {formatCurrencyFromPaise(data.remainingOtherFee)}</span>
          </div>
          <div className="mt-0.5 rounded border border-emerald-300 bg-emerald-50/70 px-1.5 py-0.5 text-[9px] font-bold text-[#064E3B]">
            <div>
              Remaining Hostel/Mess Fee (Till Present Month): {formatCurrencyFromPaise(hmTill)}
            </div>
            <div>
              Remaining Other Fee (Till Present Month): {formatCurrencyFromPaise(otherTill)}
            </div>
          </div>
        </div>

        <div className="col-span-3 flex flex-col justify-between text-right">
          <div className="truncate text-[9px] text-slate-600">
            {data.collectedByName ? `Collected by: ${data.collectedByName}` : 'Accounts Office'}
          </div>
          <div className="mt-4 border-t border-slate-500 pt-0.5 text-[9.5px] font-bold text-slate-900">
            Authorised Signatory
          </div>
        </div>
      </div>
    </div>
  );
}

export function ReceiptPrintDialog({
  receipt,
  onClose,
}: {
  receipt: PrintableReceiptData | null;
  onClose: () => void;
}) {
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  const handleDownloadPdf = async () => {
    if (!receipt?.receiptId) return;
    setDownloadingPdf(true);
    try {
      await openAuthenticatedPdf(
        `/fees/receipts/${receipt.receiptId}/pdf`,
        `NKC-Receipt-${receipt.receiptNumber}.pdf`,
      );
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Failed to download receipt PDF.'));
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <Dialog open={Boolean(receipt)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-primary" aria-hidden="true" />
            Duplicate A4 Money Receipt Preview #{receipt?.receiptNumber}
          </DialogTitle>
          <DialogDescription>
            Both Parent/Student Copy and Institute/Office Copy are formatted to print cleanly onto a single A4 sheet.
          </DialogDescription>
        </DialogHeader>

        {receipt && (
          <>
            <style>{`
              @media print {
                body * { visibility: hidden !important; }
                #nkc-a4-receipt-print-sheet,
                #nkc-a4-receipt-print-sheet * {
                  visibility: visible !important;
                }
                #nkc-a4-receipt-print-sheet {
                  position: fixed !important;
                  top: 0 !important;
                  left: 0 !important;
                  width: 100% !important;
                  padding: 4mm 6mm !important;
                  margin: 0 !important;
                  background: #ffffff !important;
                  border: none !important;
                  box-shadow: none !important;
                }
                @page {
                  size: A4 portrait;
                  margin: 4mm;
                }
              }
            `}</style>

            <div
              id="nkc-a4-receipt-print-sheet"
              className="space-y-3 rounded-xl border border-border bg-white p-3 text-slate-900 shadow-xs"
            >
              <ReceiptCopyCard data={receipt} copyLabel="PARENT / STUDENT COPY" />

              <div className="relative flex items-center justify-center py-0.5">
                <div className="w-full border-t border-dashed border-slate-400" />
                <span className="absolute bg-white px-2 text-[9px] font-bold uppercase tracking-wider text-slate-500">
                  Cut Here • Parent Copy Above / Office Copy Below
                </span>
              </div>

              <ReceiptCopyCard data={receipt} copyLabel="INSTITUTE / OFFICE COPY" />
            </div>
          </>
        )}

        <DialogFooter className="gap-2 border-t border-border pt-3">
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
          {receipt?.receiptId && (
            <Button
              type="button"
              variant="outline"
              onClick={handleDownloadPdf}
              isLoading={downloadingPdf}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Download A4 Duplicate PDF
            </Button>
          )}
          <Button type="button" onClick={handlePrint}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print A4 Duplicate
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
