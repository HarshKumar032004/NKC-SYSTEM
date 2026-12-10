import PDFDocument from 'pdfkit';
import { FeeChargeType, InstallmentStatus } from '@prisma/client';
import { resolveEffectiveInstallmentStatus } from '../fees/fee-calculator.util';

export interface NoDuesInstallmentInput {
  id: string;
  dueDate: Date | string;
  amountDue: number;
  amountPaid: number;
  status: InstallmentStatus;
  chargeType: FeeChargeType;
  label?: string | null;
  tuitionComponent?: number;
  hostelComponent?: number;
  messComponent?: number;
  sessionId?: string | null;
  session?: { id: string; name: string } | null;
  feeStructure?: {
    id?: string;
    name?: string | null;
    sessionId?: string | null;
    session?: { id: string; name: string } | null;
  } | null;
}

export interface NoDuesEligibilityResult {
  eligible: boolean;
  studentId: string;
  enrollmentNumber: string;
  studentName: string;
  totalBilled: number;
  totalPaid: number;
  totalPendingDues: number;
  breakdown: {
    tuitionPending: number;
    hostelPending: number;
    messPending: number;
    inventoryPending: number;
    finePending: number;
    otherPending: number;
  };
  bySession: Array<{
    sessionId: string | null;
    sessionName: string;
    pendingAmount: number;
    unpaidCount: number;
  }>;
  unpaidItems: Array<{
    installmentId: string;
    label: string;
    chargeType: string;
    sessionName: string;
    amountDue: number;
    amountPaid: number;
    remainingDue: number;
    dueDate: string;
    status: string;
  }>;
}

export function computeNoDuesEligibility(params: {
  student: {
    id: string;
    enrollmentNumber: string;
    firstName: string;
    lastName: string;
    session?: { id: string; name: string } | null;
  };
  installments: NoDuesInstallmentInput[];
  now?: Date;
}): NoDuesEligibilityResult {
  const { student, installments, now = new Date() } = params;

  let totalBilled = 0;
  let totalPaid = 0;
  let totalPendingDues = 0;

  const breakdown = {
    tuitionPending: 0,
    hostelPending: 0,
    messPending: 0,
    inventoryPending: 0,
    finePending: 0,
    otherPending: 0,
  };

  const sessionMap = new Map<
    string,
    { sessionId: string | null; sessionName: string; pendingAmount: number; unpaidCount: number }
  >();
  const unpaidItems: NoDuesEligibilityResult['unpaidItems'] = [];

  for (const inst of installments) {
    const effectiveStatus = resolveEffectiveInstallmentStatus(
      inst.status,
      inst.dueDate,
      inst.amountDue,
      inst.amountPaid,
      now,
    );

    if (effectiveStatus === ('WAIVED' as InstallmentStatus)) {
      continue;
    }

    totalBilled += inst.amountDue;
    totalPaid += inst.amountPaid;

    const remainingDue = Math.max(0, inst.amountDue - inst.amountPaid);
    if (remainingDue <= 0) {
      continue;
    }

    totalPendingDues += remainingDue;

    const chargeType = String(inst.chargeType);
    if (chargeType === 'INVENTORY_ITEM') {
      breakdown.inventoryPending += remainingDue;
    } else if (chargeType === 'FINE') {
      breakdown.finePending += remainingDue;
    } else if (chargeType === 'HOSTEL_MESS') {
      const hostelRatio = (inst.hostelComponent ?? 0) + (inst.messComponent ?? 0);
      if (hostelRatio > 0) {
        const hShare = Math.round((remainingDue * (inst.hostelComponent ?? 0)) / hostelRatio);
        breakdown.hostelPending += hShare;
        breakdown.messPending += Math.max(0, remainingDue - hShare);
      } else {
        breakdown.hostelPending += remainingDue;
      }
    } else if (chargeType === 'COMBINED_INSTALLMENT') {
      const tComp = inst.tuitionComponent ?? 0;
      const hComp = inst.hostelComponent ?? 0;
      const mComp = inst.messComponent ?? 0;
      const sumComp = tComp + hComp + mComp;
      if (sumComp > 0) {
        const tShare = Math.round((remainingDue * tComp) / sumComp);
        const hShare = Math.round((remainingDue * hComp) / sumComp);
        const mShare = Math.max(0, remainingDue - tShare - hShare);
        breakdown.tuitionPending += tShare;
        breakdown.hostelPending += hShare;
        breakdown.messPending += mShare;
      } else {
        breakdown.tuitionPending += remainingDue;
      }
    } else if (chargeType === 'TUITION_INSTALLMENT') {
      breakdown.tuitionPending += remainingDue;
    } else {
      breakdown.otherPending += remainingDue;
    }

    const sessionId = inst.sessionId ?? inst.feeStructure?.sessionId ?? student.session?.id ?? null;
    const sessionName =
      inst.session?.name ??
      inst.feeStructure?.session?.name ??
      (sessionId && student.session?.id === sessionId ? student.session.name : undefined) ??
      'General / Unassigned';
    const sessionBucketKey = sessionId ?? `name:${sessionName}`;
    const existingSession = sessionMap.get(sessionBucketKey);
    if (existingSession) {
      existingSession.pendingAmount += remainingDue;
      existingSession.unpaidCount += 1;
    } else {
      sessionMap.set(sessionBucketKey, {
        sessionId,
        sessionName,
        pendingAmount: remainingDue,
        unpaidCount: 1,
      });
    }

    const dueDateIso =
      inst.dueDate instanceof Date
        ? inst.dueDate.toISOString()
        : new Date(inst.dueDate).toISOString();

    unpaidItems.push({
      installmentId: inst.id,
      label: inst.label || inst.feeStructure?.name || 'Fee Installment',
      chargeType,
      sessionName,
      amountDue: inst.amountDue,
      amountPaid: inst.amountPaid,
      remainingDue,
      dueDate: dueDateIso,
      status: effectiveStatus,
    });
  }

  return {
    eligible: totalPendingDues === 0,
    studentId: student.id,
    enrollmentNumber: student.enrollmentNumber,
    studentName: `${student.firstName} ${student.lastName}`.trim(),
    totalBilled,
    totalPaid,
    totalPendingDues,
    breakdown,
    bySession: Array.from(sessionMap.values()),
    unpaidItems,
  };
}

function formatRupees(paise: number): string {
  return `Rs. ${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDisplayDate(value?: Date | string | null): string {
  if (!value) return 'N/A';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export async function buildNoDuesCertificatePdfBuffer(params: {
  student: any;
  branch: any;
  instituteSettings?: any;
  eligibility: NoDuesEligibilityResult;
  certificateRef: string;
  issuedAt: Date;
}): Promise<Buffer> {
  const { student, branch, instituteSettings, eligibility, certificateRef, issuedAt } = params;

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 44 });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));

      const pageWidth = doc.page.width;
      const contentWidth = pageWidth - 88;
      const instituteName =
        instituteSettings?.displayName || branch?.name || 'NKC INSTITUTE';
      const tagline = instituteSettings?.tagline || 'Academic & Residential Excellence';
      const addressParts = [
        instituteSettings?.address || branch?.address,
        instituteSettings?.city || branch?.city,
        instituteSettings?.state || branch?.state,
        instituteSettings?.pincode || branch?.zipCode,
      ]
        .filter(Boolean)
        .join(', ');
      const contactLine = [
        instituteSettings?.supportPhone || branch?.contactPhone,
        instituteSettings?.supportEmail || branch?.email,
        instituteSettings?.website,
      ]
        .filter(Boolean)
        .join('  |  ');

      // Outer certificate border
      doc
        .lineWidth(1.5)
        .strokeColor('#0f5132')
        .rect(28, 28, pageWidth - 56, doc.page.height - 56)
        .stroke();
      doc
        .lineWidth(0.5)
        .strokeColor('#cbd5e1')
        .rect(34, 34, pageWidth - 68, doc.page.height - 68)
        .stroke();

      // Top Header Banner
      doc.rect(44, 44, contentWidth, 82).fill('#0f5132');
      doc
        .fillColor('#ffffff')
        .font('Helvetica-Bold')
        .fontSize(18)
        .text(instituteName.toUpperCase(), 54, 56, {
          width: contentWidth - 20,
          align: 'center',
        });
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor('#d1fae5')
        .text(tagline, 54, 79, { width: contentWidth - 20, align: 'center' });
      if (addressParts) {
        doc
          .fontSize(8.5)
          .fillColor('#ecfdf5')
          .text(addressParts, 54, 94, { width: contentWidth - 20, align: 'center' });
      }
      if (contactLine) {
        doc
          .fontSize(8)
          .fillColor('#d1fae5')
          .text(contactLine, 54, 108, { width: contentWidth - 20, align: 'center' });
      }

      // Certificate Title & Metadata Strip
      doc.y = 144;
      doc
        .fillColor('#0f172a')
        .font('Helvetica-Bold')
        .fontSize(16)
        .text('NO-DUES CLEARANCE CERTIFICATE', 44, 144, {
          width: contentWidth,
          align: 'center',
        });
      doc
        .moveTo(190, 166)
        .lineTo(pageWidth - 190, 166)
        .lineWidth(1.5)
        .strokeColor('#059669')
        .stroke();

      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor('#475569')
        .text(`Certificate Ref: ${certificateRef}`, 44, 178, { width: contentWidth / 2 })
        .text(`Issue Date: ${formatDisplayDate(issuedAt)}`, pageWidth / 2, 178, {
          width: contentWidth / 2,
          align: 'right',
        });

      // Student Details Card
      const primaryGuardian =
        student.guardians?.find((g: any) => g.isPrimary) ?? student.guardians?.[0];
      const activeEnrollment =
        student.enrollments?.find((e: any) => e.status === 'ACTIVE') ?? student.enrollments?.[0];
      const batchLabel = activeEnrollment?.batch?.name || 'Not Assigned';
      const sessionLabel =
        student.session?.name || activeEnrollment?.batch?.session?.name || 'All Sessions';

      const latestStay = student.hostelStays?.[0] ?? null;
      let residenceLabel = student.isHosteler ? 'Hosteler (Active)' : 'Day Scholar';
      if (latestStay) {
        const stayIn = formatDisplayDate(latestStay.checkInDate);
        if (latestStay.status === 'ACTIVE_HOSTELER') {
          residenceLabel = `Hosteler (Checked in ${stayIn}${latestStay.roomNo ? `, Room ${latestStay.roomNo}` : ''})`;
        } else if (latestStay.leaveDate) {
          residenceLabel = `Day Scholar (Hostel Stay: ${stayIn} to ${formatDisplayDate(latestStay.leaveDate)})`;
        }
      }

      const infoTop = 204;
      doc.roundedRect(44, infoTop, contentWidth, 126, 6).fillAndStroke('#f8fafc', '#cbd5e1');

      const leftColX = 58;
      const rightColX = 312;
      const rowHeight = 22;

      const writeField = (x: number, y: number, label: string, val: string) => {
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#64748b').text(label, x, y);
        doc
          .font('Helvetica-Bold')
          .fontSize(10)
          .fillColor('#0f172a')
          .text(val || 'N/A', x + 95, y - 1, { width: 155 });
      };

      writeField(leftColX, infoTop + 14, 'Student Name:', eligibility.studentName);
      writeField(rightColX, infoTop + 14, 'Enrollment No:', student.enrollmentNumber);
      writeField(
        leftColX,
        infoTop + 14 + rowHeight,
        'Guardian:',
        primaryGuardian
          ? `${primaryGuardian.name} (${primaryGuardian.relationship})`
          : 'Not Recorded',
      );
      writeField(rightColX, infoTop + 14 + rowHeight, 'Branch:', branch?.name || 'Main Campus');
      writeField(leftColX, infoTop + 14 + rowHeight * 2, 'Academic Session:', sessionLabel);
      writeField(rightColX, infoTop + 14 + rowHeight * 2, 'Batch:', batchLabel);
      writeField(
        leftColX,
        infoTop + 14 + rowHeight * 3,
        'Admission Date:',
        formatDisplayDate(student.admissionDate),
      );
      writeField(rightColX, infoTop + 14 + rowHeight * 3, 'Student Status:', student.status);

      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#64748b')
        .text('Residence / Hostel:', leftColX, infoTop + 14 + rowHeight * 4);
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor('#0f172a')
        .text(residenceLabel, leftColX + 108, infoTop + 13 + rowHeight * 4, {
          width: contentWidth - 135,
        });

      // Declaration Body
      const declTop = infoTop + 146;
      doc
        .font('Helvetica')
        .fontSize(10.5)
        .fillColor('#1e293b')
        .text(
          `This is to certify that ${eligibility.studentName} (Enrollment No. ${student.enrollmentNumber}), enrolled under ${instituteName} (${branch?.name || 'Institute Campus'}), has settled all financial, residential, material, and disciplinary obligations up to ${formatDisplayDate(issuedAt)}. No outstanding dues remain payable against any academic session.`,
          44,
          declTop,
          { width: contentWidth, align: 'justify', lineGap: 4 },
        );

      // Clearance Verification Table
      const tableTop = declTop + 72;
      doc
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .fillColor('#0f172a')
        .text('Department & Account Clearance Verification', 44, tableTop);

      const headerY = tableTop + 18;
      doc.rect(44, headerY, contentWidth, 24).fill('#e2e8f0');
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a');
      doc.text('Fee / Clearance Category', 54, headerY + 7);
      doc.text('Scope Verified', 270, headerY + 7);
      doc.text('Pending Due', 390, headerY + 7);
      doc.text('Clearance Status', 470, headerY + 7);

      const rows = [
        ['Tuition & Academic Fees', 'All Sessions', 'Rs. 0.00', 'CLEARED'],
        ['Hostel & Accommodation Fees', 'All Hostel Stays', 'Rs. 0.00', 'CLEARED'],
        ['Mess & Dining Charges', 'All Sessions', 'Rs. 0.00', 'CLEARED'],
        ['Inventory, Library & Study Materials', 'All Issuances', 'Rs. 0.00', 'CLEARED'],
        ['Disciplinary Fines & Penalties', 'All Records', 'Rs. 0.00', 'CLEARED'],
      ];

      let curY = headerY + 24;
      rows.forEach(([category, scope, pending, status], idx) => {
        if (idx % 2 === 1) {
          doc.rect(44, curY, contentWidth, 22).fill('#f8fafc');
        }
        doc
          .moveTo(44, curY + 22)
          .lineTo(44 + contentWidth, curY + 22)
          .lineWidth(0.5)
          .strokeColor('#e2e8f0')
          .stroke();

        doc.font('Helvetica').fontSize(9).fillColor('#1e293b');
        doc.text(category, 54, curY + 6);
        doc.text(scope, 270, curY + 6);
        doc.text(pending, 390, curY + 6);
        doc.font('Helvetica-Bold').fillColor('#059669').text(status, 470, curY + 6);
        curY += 22;
      });

      // Totals Summary Banner
      const summaryY = curY + 14;
      doc.roundedRect(44, summaryY, contentWidth, 42, 6).fillAndStroke('#ecfdf5', '#6ee7b7');
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#065f46');
      doc.text(`Total Net Billed: ${formatRupees(eligibility.totalBilled)}`, 58, summaryY + 14);
      doc.text(`Total Paid / Settled: ${formatRupees(eligibility.totalPaid)}`, 235, summaryY + 14);
      doc.text(`Outstanding Balance: Rs. 0.00`, 415, summaryY + 14);

      // Signatures Block
      const sigY = 695;
      const sigWidth = 140;
      const sigPositions = [48, 226, 404];
      const sigTitles = [
        'Accounts Officer',
        latestStay ? 'Hostel Warden / Admin' : 'Office / Operations',
        'Principal / Director',
      ];

      sigPositions.forEach((x, idx) => {
        doc
          .moveTo(x, sigY)
          .lineTo(x + sigWidth, sigY)
          .lineWidth(0.8)
          .strokeColor('#64748b')
          .stroke();
        doc
          .font('Helvetica-Bold')
          .fontSize(9)
          .fillColor('#0f172a')
          .text(sigTitles[idx], x, sigY + 6, { width: sigWidth, align: 'center' });
        doc
          .font('Helvetica')
          .fontSize(7.5)
          .fillColor('#64748b')
          .text('Authorized Signatory', x, sigY + 19, { width: sigWidth, align: 'center' });
      });

      // Footer note
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#64748b')
        .text(
          'This document is system-verified against all session ledgers, inventory issuances, and disciplinary fine records at NKC IMS.',
          44,
          762,
          { width: contentWidth, align: 'center' },
        );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
