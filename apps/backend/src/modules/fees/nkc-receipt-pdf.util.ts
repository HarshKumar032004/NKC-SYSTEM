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
  branchAddress?: string | null;
  branchAcademicLevel?: string | null;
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

function drawCheckboxCompact(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  checked: boolean,
  label: string,
  extraText?: string,
) {
  doc.save();
  doc
    .lineWidth(0.9)
    .strokeColor(checked ? '#065F46' : '#64748B')
    .rect(x, y, 8.5, 8.5)
    .stroke();
  if (checked) {
    doc
      .fillColor('#065F46')
      .rect(x + 1.8, y + 1.8, 4.9, 4.9)
      .fill();
  }
  doc
    .fillColor('#0F172A')
    .font(checked ? 'Helvetica-Bold' : 'Helvetica')
    .fontSize(8)
    .text(label, x + 12, y + 0.5, { lineBreak: false });
  if (extraText) {
    doc
      .fillColor('#334155')
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .text(extraText, x + 76, y + 0.8, { lineBreak: false });
  }
  doc.restore();
}

function formatBranchAddressHeader(input: NkcReceiptPdfInput): string {
  const levelLabel =
    input.branchAcademicLevel === 'JUNIOR'
      ? 'Junior Branch'
      : input.branchAcademicLevel === 'SENIOR'
        ? 'Senior Branch'
        : null;

  const branchTitle =
    levelLabel && !input.branchName.toLowerCase().includes(levelLabel.toLowerCase())
      ? `${input.branchName} (${levelLabel})`
      : input.branchName;

  const fallbackInstituteAddress = [
    input.instituteSettings?.address,
    input.instituteSettings?.city,
    input.instituteSettings?.state,
    input.instituteSettings?.pincode,
  ]
    .filter(Boolean)
    .join(', ');

  const resolvedAddress = input.branchAddress?.trim() || fallbackInstituteAddress;
  const resolvedPhone = input.branchPhone?.trim() || input.instituteSettings?.supportPhone?.trim();

  return [branchTitle, resolvedAddress, resolvedPhone ? `Tel: ${resolvedPhone}` : null]
    .filter(Boolean)
    .join('  •  ');
}

function drawReceiptHalfPageCopy(
  doc: PDFKit.PDFDocument,
  input: NkcReceiptPdfInput,
  copyTop: number,
  copyLabel: 'PARENT / STUDENT COPY' | 'INSTITUTE / OFFICE COPY',
  derived: {
    headTotals: Record<'TUITION' | 'HOSTEL' | 'MESS' | 'OTHER', number>;
    accountSummary: string;
    effectiveUtrText: string;
    wordsText: string;
  },
) {
  const pageLeft = 28;
  const pageWidth = doc.page.width - 56; // ~539pt on A4 (595.28pt)
  const copyHeight = 374;

  // Top Header Banner: MONEY RECEIPT + Copy Label
  doc
    .fillColor('#064E3B')
    .rect(pageLeft, copyTop, pageWidth, 18)
    .fill();
  doc
    .fillColor('#FFFFFF')
    .font('Helvetica-Bold')
    .fontSize(10)
    .text('MONEY RECEIPT', pageLeft + 10, copyTop + 4, {
      width: pageWidth - 20,
      align: 'center',
      characterSpacing: 1.2,
      lineBreak: false,
    });
  doc
    .fillColor('#D1FAE5')
    .font('Helvetica-Bold')
    .fontSize(7)
    .text(copyLabel, pageLeft + 8, copyTop + 5.5, {
      width: pageWidth - 16,
      align: 'right',
      lineBreak: false,
    });

  // Brand Header Row
  const headerY = copyTop + 22;
  if (input.logoBuffer) {
    try {
      doc.image(input.logoBuffer, pageLeft + 8, headerY + 2, {
        fit: [34, 34],
        align: 'center',
        valign: 'center',
      });
    } catch {
      // Fallback crest rendered below when image decode fails
    }
  }
  if (!input.logoBuffer) {
    doc.save();
    doc
      .circle(pageLeft + 26, headerY + 20, 16)
      .lineWidth(1.5)
      .strokeColor('#065F46')
      .fillAndStroke('#ECFDF5', '#065F46');
    doc
      .fillColor('#064E3B')
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .text('NKC', pageLeft + 10, headerY + 15.5, { width: 32, align: 'center', lineBreak: false });
    doc.restore();
  }

  const rawDisplay = input.instituteSettings?.displayName?.trim();
  const instituteTitle =
    !rawDisplay || rawDisplay.toUpperCase() === 'NKC CAMPUS'
      ? 'NAVODAYA KNOWLEDGE CITY'
      : rawDisplay.toUpperCase();
  const subtitle = 'An Institute of IIT | JEE | NEET';
  const branchAddressLine = formatBranchAddressHeader(input);

  const textAreaX = pageLeft + 52;
  const textAreaW = pageWidth - 62;

  doc
    .fillColor('#0F172A')
    .font('Helvetica-Bold')
    .fontSize(13.5)
    .text(instituteTitle, textAreaX, headerY + 1, {
      width: textAreaW,
      align: 'center',
      lineBreak: false,
    });
  doc
    .fillColor('#065F46')
    .font('Helvetica-Bold')
    .fontSize(8)
    .text(subtitle, textAreaX, headerY + 16.5, {
      width: textAreaW,
      align: 'center',
      lineBreak: false,
    });
  doc
    .fillColor('#475569')
    .font('Helvetica')
    .fontSize(7.2)
    .text(branchAddressLine, textAreaX, headerY + 27.5, {
      width: textAreaW,
      height: 18,
      align: 'center',
      ellipsis: true,
    });

  // Meta Bar: Branch (+ Junior/Senior) | No. | Date | Optional TX-Date
  const metaY = headerY + 46;
  doc
    .lineWidth(0.75)
    .strokeColor('#CBD5E1')
    .fillColor('#F8FAFC')
    .rect(pageLeft, metaY, pageWidth, 21)
    .fillAndStroke();

  const levelShort =
    input.branchAcademicLevel === 'JUNIOR'
      ? 'Junior'
      : input.branchAcademicLevel === 'SENIOR'
        ? 'Senior'
        : null;
  const branchBadgeLabel =
    levelShort && !input.branchName.toLowerCase().includes(levelShort.toLowerCase())
      ? `${input.branchName} (${levelShort})`
      : input.branchName || 'Main Campus';

  doc
    .fillColor('#334155')
    .font('Helvetica-Bold')
    .fontSize(8)
    .text('Branch: ', pageLeft + 8, metaY + 6.5, { continued: true, lineBreak: false })
    .fillColor('#0F172A')
    .text(branchBadgeLabel, { width: 190, ellipsis: true, lineBreak: false });

  doc
    .fillColor('#334155')
    .font('Helvetica-Bold')
    .fontSize(8)
    .text('Receipt No.: ', pageLeft + 215, metaY + 6.5, { continued: true, lineBreak: false })
    .fillColor('#065F46')
    .text(input.receiptNumber, { lineBreak: false });

  const dateLabel = formatDateDdMmYyyy(input.receiptDate);
  const txDateStr = input.transactionDate ? formatDateDdMmYyyy(input.transactionDate) : null;
  doc
    .fillColor('#334155')
    .font('Helvetica-Bold')
    .fontSize(7.8)
    .text(
      txDateStr ? `Date: ${dateLabel}  |  TX-Date: ${txDateStr}` : `Date: ${dateLabel}`,
      pageLeft + 325,
      metaY + 6.5,
      { width: pageWidth - 333, align: 'right', lineBreak: false },
    );

  // Body Lines: Payer, Student, Batch/Session, Address, Amount in Words
  const bodyY = metaY + 26;
  const drawLabeledLine = (
    label: string,
    value: string,
    y: number,
    rightLabel?: string,
    rightValue?: string,
  ) => {
    doc
      .fillColor('#475569')
      .font('Helvetica')
      .fontSize(8.2)
      .text(label, pageLeft + 8, y, { continued: true, lineBreak: false })
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .text(` ${value}`, {
        width: rightLabel ? 295 : pageWidth - 20,
        ellipsis: true,
        lineBreak: false,
      });
    if (rightLabel && rightValue) {
      doc
        .fillColor('#475569')
        .font('Helvetica')
        .fontSize(8.2)
        .text(rightLabel, pageLeft + 320, y, { continued: true, lineBreak: false })
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .text(` ${rightValue}`, {
          width: pageWidth - 328,
          align: 'right',
          ellipsis: true,
          lineBreak: false,
        });
    }
    doc
      .moveTo(pageLeft + 8, y + 11.5)
      .lineTo(pageLeft + pageWidth - 8, y + 11.5)
      .lineWidth(0.5)
      .strokeColor('#E2E8F0')
      .stroke();
  };

  drawLabeledLine('Received with thanks from:', input.receivedFrom || input.studentName, bodyY);
  const batchSessionLabel = [input.batchName, input.sessionName ? `(${input.sessionName})` : null]
    .filter(Boolean)
    .join(' ');
  const studentIdSuffix = input.rollNumber
    ? `${input.enrollmentNumber} / Roll ${input.rollNumber}`
    : input.enrollmentNumber;
  drawLabeledLine(
    'Student Name:',
    `${input.studentName} (${studentIdSuffix})`,
    bodyY + 16,
    'Batch:',
    batchSessionLabel || '—',
  );
  drawLabeledLine('Address:', input.address || '—', bodyY + 32);
  drawLabeledLine('The sum of Rupees:', derived.wordsText, bodyY + 48);

  // Middle Grid: Modes | Fee Heads | Bold Amount + UTR + Bank Accounts
  const gridY = bodyY + 66;
  const gridHeight = 82;
  doc
    .lineWidth(0.75)
    .strokeColor('#CBD5E1')
    .rect(pageLeft, gridY, pageWidth, gridHeight)
    .stroke();

  const col1W = 135;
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
    .fontSize(7)
    .text('PAYMENT MODE', pageLeft + 8, gridY + 5.5, { lineBreak: false });
  drawCheckboxCompact(doc, pageLeft + 8, gridY + 18, normalizedMode === 'CHEQUE', 'Cheque');
  drawCheckboxCompact(doc, pageLeft + 8, gridY + 33, normalizedMode === 'CASH', 'Cash');
  drawCheckboxCompact(
    doc,
    pageLeft + 8,
    gridY + 48,
    normalizedMode === 'ONLINE' || normalizedMode === 'UPI' || normalizedMode === 'BANK_TRANSFER',
    'Online / UPI',
  );
  drawCheckboxCompact(
    doc,
    pageLeft + 8,
    gridY + 63,
    normalizedMode === 'SWAP_MACHINE' || normalizedMode === 'CARD',
    'Swap Machine',
  );

  // Col 2: Fee Allocation Heads
  const col2X = pageLeft + col1W + 8;
  doc
    .fillColor('#475569')
    .font('Helvetica-Bold')
    .fontSize(7)
    .text('FEE ALLOCATION HEADS', col2X, gridY + 5.5, { lineBreak: false });
  drawCheckboxCompact(
    doc,
    col2X,
    gridY + 18,
    derived.headTotals.TUITION > 0,
    'Tuition fee',
    derived.headTotals.TUITION > 0 ? `Rs. ${formatInr(derived.headTotals.TUITION)}/-` : '—',
  );
  drawCheckboxCompact(
    doc,
    col2X,
    gridY + 33,
    derived.headTotals.HOSTEL > 0,
    'Hostel fee',
    derived.headTotals.HOSTEL > 0 ? `Rs. ${formatInr(derived.headTotals.HOSTEL)}/-` : '—',
  );
  drawCheckboxCompact(
    doc,
    col2X,
    gridY + 48,
    derived.headTotals.MESS > 0,
    'Mess fee',
    derived.headTotals.MESS > 0 ? `Rs. ${formatInr(derived.headTotals.MESS)}/-` : '—',
  );
  drawCheckboxCompact(
    doc,
    col2X,
    gridY + 63,
    derived.headTotals.OTHER > 0,
    'Other / Amenities',
    derived.headTotals.OTHER > 0 ? `Rs. ${formatInr(derived.headTotals.OTHER)}/-` : '—',
  );

  // Col 3: Bold Paid Box + UTR + Account mapping
  const col3X = pageLeft + col1W + col2W + 8;
  const col3W = pageWidth - col1W - col2W - 16;
  doc
    .fillColor('#ECFDF5')
    .strokeColor('#065F46')
    .lineWidth(1)
    .rect(col3X, gridY + 6, col3W, 24)
    .fillAndStroke();
  doc
    .fillColor('#064E3B')
    .font('Helvetica-Bold')
    .fontSize(11.5)
    .text(`Rs. ${formatInr(input.totalAmountPaise)}/-`, col3X + 4, gridY + 12, {
      width: col3W - 8,
      align: 'center',
      lineBreak: false,
    });

  doc
    .fillColor('#475569')
    .font('Helvetica-Bold')
    .fontSize(6.8)
    .text('UTR / CHEQUE NUMBER(S)', col3X, gridY + 35, { lineBreak: false });
  doc
    .fillColor('#0F172A')
    .font('Helvetica-Bold')
    .fontSize(7.5)
    .text(derived.effectiveUtrText, col3X, gridY + 44, {
      width: col3W,
      height: 15,
      ellipsis: true,
    });
  if (derived.accountSummary) {
    doc
      .fillColor('#475569')
      .font('Helvetica')
      .fontSize(6.6)
      .text(derived.accountSummary, col3X, gridY + 60, {
        width: col3W,
        height: 18,
        ellipsis: true,
      });
  }

  // Bottom Footer Grid: Note/Remarks | Remaining Balances (inc. Till Present Month) | Signatory
  const footerY = gridY + gridHeight + 6;
  const footerH = 104;
  doc
    .lineWidth(0.75)
    .strokeColor('#CBD5E1')
    .rect(pageLeft, footerY, pageWidth, footerH)
    .stroke();

  // Left Note Box
  doc
    .fillColor('#FFFBEB')
    .rect(pageLeft + 6, footerY + 6, 128, footerH - 12)
    .fill();
  doc
    .fillColor('#92400E')
    .font('Helvetica-Bold')
    .fontSize(7.5)
    .text('Note:- Fee paid is not refundable.', pageLeft + 11, footerY + 12, {
      width: 118,
    });
  if (input.remarks?.trim()) {
    doc
      .fillColor('#78350F')
      .font('Helvetica')
      .fontSize(7)
      .text(`Remarks: ${input.remarks.trim()}`, pageLeft + 11, footerY + 34, {
        width: 118,
        height: 58,
        ellipsis: true,
      });
  }

  // Middle Remaining Balances Box
  const remX = pageLeft + 144;
  const remW = pageWidth - 280;
  const hmTill =
    input.remainingHostelMessTillPresentMonth ??
    input.remainingHostelFee + input.remainingMessFee;
  const otherTill = input.remainingOtherFeeTillPresentMonth ?? input.remainingOtherFee;

  doc
    .fillColor('#334155')
    .font('Helvetica-Bold')
    .fontSize(7.2)
    .text('REMAINING BALANCE AFTER THIS RECEIPT', remX, footerY + 8, { lineBreak: false });

  doc
    .fillColor('#0F172A')
    .font('Helvetica')
    .fontSize(7.6)
    .text(`Rem. Tuition Fee: Rs. ${formatInr(input.remainingTuitionFee)}/-`, remX, footerY + 21, {
      width: remW,
      lineBreak: false,
    })
    .text(`Rem. Hostel Fee: Rs. ${formatInr(input.remainingHostelFee)}/-`, remX, footerY + 32, {
      width: remW,
      lineBreak: false,
    })
    .text(`Rem. Mess Fee: Rs. ${formatInr(input.remainingMessFee)}/-`, remX, footerY + 43, {
      width: remW,
      lineBreak: false,
    })
    .text(`Rem. Other Fee: Rs. ${formatInr(input.remainingOtherFee)}/-`, remX, footerY + 54, {
      width: remW,
      lineBreak: false,
    });

  // Highlight Till-Present-Month dues box (#3 & #8)
  doc
    .fillColor('#F0FDF4')
    .strokeColor('#86EFAC')
    .lineWidth(0.6)
    .rect(remX - 2, footerY + 66, remW - 4, 30)
    .fillAndStroke();
  doc
    .fillColor('#064E3B')
    .font('Helvetica-Bold')
    .fontSize(7.4)
    .text(
      `Remaining Hostel/Mess Fee (Till Present Month): Rs. ${formatInr(hmTill)}/-`,
      remX + 3,
      footerY + 71,
      { width: remW - 12, lineBreak: false },
    )
    .text(
      `Remaining Other Fee (Till Present Month): Rs. ${formatInr(otherTill)}/-`,
      remX + 3,
      footerY + 83,
      { width: remW - 12, lineBreak: false },
    );

  // Right Authorised Signatory Box
  const sigX = pageLeft + pageWidth - 130;
  doc
    .fillColor('#475569')
    .font('Helvetica')
    .fontSize(7.5)
    .text(
      input.collectedByName ? `Collected by: ${input.collectedByName}` : 'Accounts Office',
      sigX,
      footerY + 12,
      { width: 120, align: 'right', ellipsis: true },
    );
  doc
    .moveTo(sigX + 10, footerY + 76)
    .lineTo(sigX + 120, footerY + 76)
    .lineWidth(0.7)
    .strokeColor('#475569')
    .stroke();
  doc
    .fillColor('#0F172A')
    .font('Helvetica-Bold')
    .fontSize(8)
    .text('Authorised Signatory', sigX, footerY + 81, {
      width: 120,
      align: 'right',
      lineBreak: false,
    });

  // Outer emerald frame around this half-page receipt slip
  doc
    .lineWidth(1.1)
    .strokeColor('#064E3B')
    .rect(pageLeft - 4, copyTop - 4, pageWidth + 8, copyHeight)
    .stroke();
}

export function buildNkcMoneyReceiptPdf(input: NkcReceiptPdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      // Zero document margin ensures exact coordinate placement keeps 2 copies on 1 single A4 sheet
      const doc = new PDFDocument({ size: 'A4', margin: 0, compress: false });
      const buffers: Buffer[] = [];
      doc.on('data', (chunk) => buffers.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);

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
        if (
          s.feeHead === 'TUITION' ||
          s.feeHead === 'HOSTEL' ||
          s.feeHead === 'MESS' ||
          s.feeHead === 'OTHER'
        ) {
          headTotals[s.feeHead] += Math.max(0, Math.round(s.amount || 0));
        } else {
          headTotals.OTHER += Math.max(0, Math.round(s.amount || 0));
        }
        if (s.accountNumber) {
          const suffix =
            s.accountNumber.length > 5 ? `...${s.accountNumber.slice(-5)}` : s.accountNumber;
          accountSet.add(`${s.feeHead} A/C ${suffix}`);
        }
        if (s.utrNumber?.trim()) {
          utrSet.add(s.utrNumber.trim());
        }
      }

      const splitSum =
        headTotals.TUITION + headTotals.HOSTEL + headTotals.MESS + headTotals.OTHER;
      if (splitSum === 0 && input.totalAmountPaise > 0) {
        headTotals.TUITION = input.totalAmountPaise;
      }

      const effectiveUtrText =
        input.utrChequeNumbers?.trim() ||
        (utrSet.size > 0 ? Array.from(utrSet).join(', ') : '—');
      const wordsText = numberToIndianRupeesWords(input.totalAmountPaise);
      const accountSummary = Array.from(accountSet).join(' | ');

      const derived = {
        headTotals,
        accountSummary,
        effectiveUtrText,
        wordsText,
      };

      // Top Half: PARENT / STUDENT COPY (y: 14..388)
      drawReceiptHalfPageCopy(doc, input, 18, 'PARENT / STUDENT COPY', derived);

      // Dashed Perforation / Cut Line in center of A4 (y = 412)
      const cutY = 412;
      doc.save();
      doc
        .lineWidth(0.8)
        .strokeColor('#94A3B8')
        .dash(5, { space: 4 })
        .moveTo(24, cutY)
        .lineTo(doc.page.width - 24, cutY)
        .stroke()
        .undash();
      doc
        .fillColor('#FFFFFF')
        .rect(doc.page.width / 2 - 115, cutY - 6, 230, 12)
        .fill();
      doc
        .fillColor('#64748B')
        .font('Helvetica-Bold')
        .fontSize(7)
        .text('CUT HERE  •  PARENT COPY ABOVE / OFFICE COPY BELOW', 24, cutY - 3, {
          width: doc.page.width - 48,
          align: 'center',
          lineBreak: false,
        });
      doc.restore();

      // Bottom Half: INSTITUTE / OFFICE COPY (y: 432..806)
      drawReceiptHalfPageCopy(doc, input, 436, 'INSTITUTE / OFFICE COPY', derived);

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
