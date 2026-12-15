import PDFDocument from 'pdfkit';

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
  if (n < 20) return ONES[n];
  const ten = Math.floor(n / 10);
  const one = n % 10;
  return one ? `${TENS[ten]} ${ONES[one]}` : TENS[ten];
}

function threeDigitWords(n: number): string {
  if (n === 0) return '';
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds && rest) return `${ONES[hundreds]} Hundred ${twoDigitWords(rest)}`;
  if (hundreds) return `${ONES[hundreds]} Hundred`;
  return twoDigitWords(rest);
}

/**
 * Converts integer paise into formal Indian Rupees words, e.g.
 * 3000000 -> "Thirty Thousand Only"
 * 12550050 -> "One Lakh Twenty Five Thousand Five Hundred and Fifty Paise Only"
 */
export function numberToIndianRupeesWords(paiseAmount: number): string {
  const safePaise = Math.max(0, Math.round(paiseAmount || 0));
  const rupees = Math.floor(safePaise / 100);
  const paise = safePaise % 100;

  if (rupees === 0 && paise === 0) {
    return 'Zero Only';
  }

  let rem = rupees;
  const parts: string[] = [];

  const crore = Math.floor(rem / 10_000_000);
  rem %= 10_000_000;
  if (crore > 0) {
    parts.push(`${threeDigitWords(crore)} Crore`);
  }

  const lakh = Math.floor(rem / 100_000);
  rem %= 100_000;
  if (lakh > 0) {
    parts.push(`${twoDigitWords(lakh)} Lakh`);
  }

  const thousand = Math.floor(rem / 1_000);
  rem %= 1_000;
  if (thousand > 0) {
    parts.push(`${twoDigitWords(thousand)} Thousand`);
  }

  if (rem > 0) {
    parts.push(threeDigitWords(rem));
  }

  const rupeeStr = parts.join(' ').trim();
  if (paise > 0) {
    const paiseStr = `${twoDigitWords(paise)} Paise`;
    return rupeeStr ? `${rupeeStr} and ${paiseStr} Only` : `${paiseStr} Only`;
  }
  return `${rupeeStr} Only`;
}

function formatInr(paise: number): string {
  const safe = Math.round(paise || 0);
  const rupees = safe / 100;
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: safe % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

function formatDateDdMmYyyy(value: Date | string | null | undefined): string {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const day = String(d.getUTCDate()).padStart(2, '0');
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const year = d.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

export interface NkcReceiptPdfInput {
  receiptNumber: string;
  receiptDate: Date | string;
  transactionDate?: Date | string | null;
  branchName: string;
  receivedFrom: string;
  studentName: string;
  enrollmentNumber: string;
  batchName?: string | null;
  sessionName?: string | null;
  address?: string | null;
  totalAmountPaise: number;
  paymentMode: string;
  utrChequeNumbers?: string | null;
  splits: Array<{
    feeHead: 'TUITION' | 'HOSTEL' | 'MESS' | 'OTHER' | string;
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
  instituteSettings?: {
    displayName?: string | null;
    tagline?: string | null;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
    supportPhone?: string | null;
    supportEmail?: string | null;
    website?: string | null;
  } | null;
  logoBuffer?: Buffer | null;
}

function drawCheckbox(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  checked: boolean,
  label: string,
  extraText?: string,
) {
  doc.save();
  doc
    .lineWidth(1)
    .strokeColor(checked ? '#065F46' : '#64748B')
    .rect(x, y, 10, 10)
    .stroke();
  if (checked) {
    doc
      .fillColor('#065F46')
      .rect(x + 2, y + 2, 6, 6)
      .fill();
  }
  doc
    .fillColor('#0F172A')
    .font(checked ? 'Helvetica-Bold' : 'Helvetica')
    .fontSize(9)
    .text(label, x + 15, y + 0.5, { lineBreak: false });
  if (extraText) {
    doc
      .fillColor('#334155')
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text(extraText, x + 90, y + 1, { lineBreak: false });
  }
  doc.restore();
}

export function buildNkcMoneyReceiptPdf(input: NkcReceiptPdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 36 });
      const buffers: Buffer[] = [];
      doc.on('data', (chunk) => buffers.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);

      const pageLeft = 36;
      const pageWidth = doc.page.width - 72; // ~523pt on A4
      const boxTop = 34;

      // Aggregate per head
      const headTotals: Record<'TUITION' | 'HOSTEL' | 'MESS' | 'OTHER', number> = {
        TUITION: 0,
        HOSTEL: 0,
        MESS: 0,
        OTHER: 0,
      };
      const accountSet = new Set<string>();
      const utrSet = new Set<string>();

      for (const s of input.splits) {
        if (s.feeHead === 'TUITION' || s.feeHead === 'HOSTEL' || s.feeHead === 'MESS' || s.feeHead === 'OTHER') {
          headTotals[s.feeHead] += Math.max(0, Math.round(s.amount || 0));
        } else {
          headTotals.OTHER += Math.max(0, Math.round(s.amount || 0));
        }
        if (s.accountNumber) {
          const suffix = s.accountNumber.length > 4 ? `...${s.accountNumber.slice(-3)}` : s.accountNumber;
          accountSet.add(`${s.feeHead} A/C ${suffix}`);
        }
        if (s.utrNumber?.trim()) {
          utrSet.add(s.utrNumber.trim());
        }
      }

      // If no splits array existed (e.g. legacy single payment), fallback to total
      const splitSum =
        headTotals.TUITION + headTotals.HOSTEL + headTotals.MESS + headTotals.OTHER;
      if (splitSum === 0 && input.totalAmountPaise > 0) {
        headTotals.TUITION = input.totalAmountPaise;
      }

      const effectiveUtrText =
        input.utrChequeNumbers?.trim() ||
        (utrSet.size > 0 ? Array.from(utrSet).join(', ') : '—');

      const wordsText = numberToIndianRupeesWords(input.totalAmountPaise);

      // Top Header Banner: MONEY RECEIPT
      doc
        .fillColor('#064E3B')
        .rect(pageLeft, boxTop, pageWidth, 24)
        .fill();
      doc
        .fillColor('#FFFFFF')
        .font('Helvetica-Bold')
        .fontSize(12)
        .text('MONEY RECEIPT', pageLeft, boxTop + 6, {
          width: pageWidth,
          align: 'center',
          characterSpacing: 1.5,
        });

      // Brand Header Row
      const headerY = boxTop + 30;
      const logoSize = 48;
      if (input.logoBuffer) {
        try {
          doc.image(input.logoBuffer, pageLeft + 10, headerY + 2, {
            fit: [logoSize, logoSize],
            align: 'center',
            valign: 'center',
          });
        } catch {
          // Fallback emblem below
        }
      }
      if (!input.logoBuffer) {
        doc.save();
        doc
          .circle(pageLeft + 34, headerY + 26, 22)
          .lineWidth(1.8)
          .strokeColor('#065F46')
          .fillAndStroke('#ECFDF5', '#065F46');
        doc
          .fillColor('#064E3B')
          .font('Helvetica-Bold')
          .fontSize(12)
          .text('NKC', pageLeft + 12, headerY + 19, { width: 44, align: 'center' });
        doc.restore();
      }

      const instituteTitle =
        (input.instituteSettings?.displayName || 'NAVODAYA KNOWLEDGE CITY').toUpperCase();
      const tagline =
        input.instituteSettings?.tagline ||
        'KNOWLEDGE CITY • EXCELLENCE IN EDUCATION & FOUNDATION COACHING';
      const instituteAddress = [
        input.instituteSettings?.address,
        input.instituteSettings?.city,
        input.instituteSettings?.state,
        input.instituteSettings?.pincode,
      ]
        .filter(Boolean)
        .join(', ');
      const contactLine = [
        input.instituteSettings?.supportPhone ? `Tel: ${input.instituteSettings.supportPhone}` : null,
        input.instituteSettings?.supportEmail || null,
      ]
        .filter(Boolean)
        .join('  |  ');

      doc
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .fontSize(15.5)
        .text(instituteTitle, pageLeft + 68, headerY + 2, {
          width: pageWidth - 78,
          align: 'center',
        });
      doc
        .fillColor('#065F46')
        .font('Helvetica-Bold')
        .fontSize(8)
        .text(tagline, pageLeft + 68, headerY + 21, {
          width: pageWidth - 78,
          align: 'center',
        });
      if (instituteAddress || contactLine) {
        doc
          .fillColor('#475569')
          .font('Helvetica')
          .fontSize(8)
          .text([instituteAddress, contactLine].filter(Boolean).join('  •  '), pageLeft + 68, headerY + 33, {
            width: pageWidth - 78,
            align: 'center',
          });
      }

      // Meta Bar: Branch | No. | Date | Optional TX-Date
      const metaY = headerY + 58;
      doc
        .lineWidth(0.8)
        .strokeColor('#CBD5E1')
        .fillColor('#F8FAFC')
        .rect(pageLeft, metaY, pageWidth, 26)
        .fillAndStroke();

      doc
        .fillColor('#334155')
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(`Branch: `, pageLeft + 10, metaY + 8, { continued: true })
        .fillColor('#0F172A')
        .text(input.branchName || 'Main Campus');

      doc
        .fillColor('#334155')
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(`No.: `, pageLeft + 215, metaY + 8, { continued: true })
        .fillColor('#065F46')
        .text(input.receiptNumber);

      const dateLabel = formatDateDdMmYyyy(input.receiptDate);
      const txDateStr = input.transactionDate ? formatDateDdMmYyyy(input.transactionDate) : null;
      doc
        .fillColor('#334155')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text(
          txDateStr ? `Date: ${dateLabel}   |   TX-Date: ${txDateStr}` : `Date: ${dateLabel}`,
          pageLeft + 310,
          metaY + 8.5,
          { width: pageWidth - 320, align: 'right' },
        );

      // Body Section: Payer, Student, Batch/Session, Address, Amount in Words
      const bodyY = metaY + 34;
      const drawLabeledLine = (label: string, value: string, y: number, rightLabel?: string, rightValue?: string) => {
        doc
          .fillColor('#475569')
          .font('Helvetica')
          .fontSize(9.5)
          .text(label, pageLeft + 10, y, { continued: true })
          .fillColor('#0F172A')
          .font('Helvetica-Bold')
          .text(` ${value}`, {
            width: rightLabel ? 290 : pageWidth - 20,
          });
        if (rightLabel && rightValue) {
          doc
            .fillColor('#475569')
            .font('Helvetica')
            .fontSize(9.5)
            .text(rightLabel, pageLeft + 310, y, { continued: true })
            .fillColor('#0F172A')
            .font('Helvetica-Bold')
            .text(` ${rightValue}`, { width: pageWidth - 320, align: 'right' });
        }
        doc
          .moveTo(pageLeft + 10, y + 14)
          .lineTo(pageLeft + pageWidth - 10, y + 14)
          .lineWidth(0.5)
          .strokeColor('#E2E8F0')
          .stroke();
      };

      drawLabeledLine('Received with thanks from:', input.receivedFrom || input.studentName, bodyY);
      const batchSessionLabel = [input.batchName, input.sessionName ? `(${input.sessionName})` : null]
        .filter(Boolean)
        .join(' ');
      drawLabeledLine(
        'Student Name:',
        `${input.studentName} (${input.enrollmentNumber})`,
        bodyY + 21,
        'Batch:',
        batchSessionLabel || '—',
      );
      drawLabeledLine('Address:', input.address || '—', bodyY + 42);
      drawLabeledLine('The sum of Rupees:', wordsText, bodyY + 63);

      // Middle Grid: Modes | Fee Heads | Bold Amount + UTR
      const gridY = bodyY + 88;
      const gridHeight = 96;
      doc
        .lineWidth(0.8)
        .strokeColor('#CBD5E1')
        .rect(pageLeft, gridY, pageWidth, gridHeight)
        .stroke();

      // Column dividers
      const col1W = 148;
      const col2W = 195;
      doc
        .moveTo(pageLeft + col1W, gridY)
        .lineTo(pageLeft + col1W, gridY + gridHeight)
        .moveTo(pageLeft + col1W + col2W, gridY)
        .lineTo(pageLeft + col1W + col2W, gridY + gridHeight)
        .stroke();

      // Col 1: Payment Mode Checkboxes
      const normalizedMode = String(input.paymentMode || '').toUpperCase();
      doc
        .fillColor('#475569')
        .font('Helvetica-Bold')
        .fontSize(8)
        .text('PAYMENT MODE', pageLeft + 10, gridY + 7);
      drawCheckbox(doc, pageLeft + 10, gridY + 23, normalizedMode === 'CHEQUE', 'Cheque');
      drawCheckbox(doc, pageLeft + 10, gridY + 40, normalizedMode === 'CASH', 'Cash');
      drawCheckbox(
        doc,
        pageLeft + 10,
        gridY + 57,
        normalizedMode === 'ONLINE' || normalizedMode === 'UPI' || normalizedMode === 'BANK_TRANSFER',
        'Online',
      );
      drawCheckbox(
        doc,
        pageLeft + 10,
        gridY + 74,
        normalizedMode === 'SWAP_MACHINE' || normalizedMode === 'CARD',
        'Swap Machine',
      );

      // Col 2: Fee Heads Checkboxes & Values
      const col2X = pageLeft + col1W + 10;
      doc
        .fillColor('#475569')
        .font('Helvetica-Bold')
        .fontSize(8)
        .text('FEE ALLOCATION HEADS', col2X, gridY + 7);
      drawCheckbox(
        doc,
        col2X,
        gridY + 23,
        headTotals.TUITION > 0,
        'Tuition fee',
        headTotals.TUITION > 0 ? `Rs. ${formatInr(headTotals.TUITION)}/-` : '—',
      );
      drawCheckbox(
        doc,
        col2X,
        gridY + 40,
        headTotals.HOSTEL > 0,
        'Hostel fee',
        headTotals.HOSTEL > 0 ? `Rs. ${formatInr(headTotals.HOSTEL)}/-` : '—',
      );
      drawCheckbox(
        doc,
        col2X,
        gridY + 57,
        headTotals.MESS > 0,
        'Mess fee',
        headTotals.MESS > 0 ? `Rs. ${formatInr(headTotals.MESS)}/-` : '—',
      );
      drawCheckbox(
        doc,
        col2X,
        gridY + 74,
        headTotals.OTHER > 0,
        'Other fee',
        headTotals.OTHER > 0 ? `Rs. ${formatInr(headTotals.OTHER)}/-` : '—',
      );

      // Col 3: Bold ₹ Amount Box & UTR/Cheque Info
      const col3X = pageLeft + col1W + col2W + 10;
      const col3W = pageWidth - col1W - col2W - 20;
      doc
        .fillColor('#ECFDF5')
        .strokeColor('#065F46')
        .lineWidth(1.2)
        .rect(col3X, gridY + 8, col3W, 28)
        .fillAndStroke();
      doc
        .fillColor('#064E3B')
        .font('Helvetica-Bold')
        .fontSize(13)
        .text(`Rs. ${formatInr(input.totalAmountPaise)}/-`, col3X + 6, gridY + 15, {
          width: col3W - 12,
          align: 'center',
        });

      doc
        .fillColor('#475569')
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .text('UTR / CHEQUE NUMBER(S)', col3X, gridY + 43);
      doc
        .fillColor('#0F172A')
        .font('Helvetica')
        .fontSize(8)
        .text(effectiveUtrText, col3X, gridY + 54, { width: col3W, height: 18 });
      if (accountSet.size > 0) {
        doc
          .fillColor('#475569')
          .font('Helvetica')
          .fontSize(7)
          .text(Array.from(accountSet).join(' | '), col3X, gridY + 75, {
            width: col3W,
            height: 18,
          });
      }

      // Bottom Footer Grid: Note | Remaining Balances | Collector Signatory
      const footerY = gridY + gridHeight + 10;
      const footerH = 82;
      doc
        .lineWidth(0.8)
        .strokeColor('#CBD5E1')
        .rect(pageLeft, footerY, pageWidth, footerH)
        .stroke();

      // Left Note Box
      doc
        .fillColor('#FFFBEB')
        .rect(pageLeft + 8, footerY + 8, 138, footerH - 16)
        .fill();
      doc
        .fillColor('#92400E')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text('Note:- Fee paid is not refundable', pageLeft + 14, footerY + 14, {
          width: 126,
        });
      if (input.remarks?.trim()) {
        doc
          .fillColor('#78350F')
          .font('Helvetica')
          .fontSize(7.5)
          .text(`Remarks: ${input.remarks.trim()}`, pageLeft + 14, footerY + 36, {
            width: 126,
            height: 28,
          });
      }

      // Middle Remaining Balances Box
      const remX = pageLeft + 158;
      doc
        .fillColor('#334155')
        .font('Helvetica-Bold')
        .fontSize(8)
        .text('REMAINING BALANCE AFTER THIS RECEIPT', remX, footerY + 8);
      doc
        .fillColor('#0F172A')
        .font('Helvetica')
        .fontSize(8)
        .text(
          `Remaining Hostel Fee: Rs. ${formatInr(input.remainingHostelFee)}/-`,
          remX,
          footerY + 20,
        )
        .text(
          `Remaining Mess Fee:   Rs. ${formatInr(input.remainingMessFee)}/-`,
          remX,
          footerY + 31,
        )
        .text(
          `Remaining Tuition Fee (if any): Rs. ${formatInr(input.remainingTuitionFee)}/-`,
          remX,
          footerY + 42,
        )
        .text(
          `Till Present Month (Hostel+Mess): Rs. ${formatInr(input.remainingHostelMessTillPresentMonth ?? (input.remainingHostelFee + input.remainingMessFee))}/-`,
          remX,
          footerY + 53,
        )
        .text(
          `Till Present Month (Other/Amenities): Rs. ${formatInr(input.remainingOtherFeeTillPresentMonth ?? input.remainingOtherFee)}/-`,
          remX,
          footerY + 64,
        );

      // Right Authorised Signatory Box
      const sigX = pageLeft + pageWidth - 140;
      doc
        .fillColor('#475569')
        .font('Helvetica')
        .fontSize(8)
        .text(
          input.collectedByName ? `Collected by: ${input.collectedByName}` : 'Accounts Office',
          sigX,
          footerY + 12,
          { width: 130, align: 'right' },
        );
      doc
        .moveTo(sigX + 10, footerY + 52)
        .lineTo(sigX + 130, footerY + 52)
        .lineWidth(0.7)
        .strokeColor('#475569')
        .stroke();
      doc
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text('Authorised Signatory', sigX, footerY + 56, {
          width: 130,
          align: 'right',
        });

      // Outer border around whole receipt slip
      doc
        .lineWidth(1.2)
        .strokeColor('#064E3B')
        .rect(pageLeft - 4, boxTop - 4, pageWidth + 8, footerY + footerH - boxTop + 12)
        .stroke();

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
