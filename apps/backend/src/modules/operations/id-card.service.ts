import { Injectable, NotFoundException, Optional, Inject, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { STORAGE_CLIENT } from '../storage/storage.module';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

export interface BulkIdCardFilter {
  sessionId?: string;
  courseId?: string;
  batchId?: string;
  studentIds?: string[];
}

interface PreparedCardAssets {
  student: any;
  photoBuffer: Buffer | null;
  qrBuffer: Buffer | null;
}

const BLOOD_GROUP_LABELS = new Map<string, string>([
  ['A_POS', 'A+'],
  ['A_NEG', 'A-'],
  ['A_POSITIVE', 'A+'],
  ['A_NEGATIVE', 'A-'],
  ['B_POS', 'B+'],
  ['B_NEG', 'B-'],
  ['B_POSITIVE', 'B+'],
  ['B_NEGATIVE', 'B-'],
  ['AB_POS', 'AB+'],
  ['AB_NEG', 'AB-'],
  ['AB_POSITIVE', 'AB+'],
  ['AB_NEGATIVE', 'AB-'],
  ['O_POS', 'O+'],
  ['O_NEG', 'O-'],
  ['O_POSITIVE', 'O+'],
  ['O_NEGATIVE', 'O-'],
]);

@Injectable()
export class IdCardService {
  private readonly logger = new Logger(IdCardService.name);
  private readonly bucketName: string;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(STORAGE_CLIENT) private readonly s3Client?: S3Client,
    @Optional() private readonly configService?: ConfigService,
  ) {
    this.bucketName = this.configService?.get<string>('R2_BUCKET_NAME') || 'nkc-ims-vault';
  }

  private formatBloodGroup(value?: string | null): string {
    if (!value) return 'N/A';
    return BLOOD_GROUP_LABELS.get(value) || value;
  }

  private formatShortDate(value?: Date | string | null): string {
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

  private truncate(value: string, maxLen: number): string {
    const clean = value.replace(/\s+/g, ' ').trim();
    if (clean.length <= maxLen) return clean;
    return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
  }

  private isSupportedPdfImage(buf: Buffer): boolean {
    if (!buf || buf.length < 4) return false;
    const isPng =
      buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    return isPng || isJpeg;
  }

  private async streamToBuffer(body: any): Promise<Buffer> {
    if (!body) return Buffer.alloc(0);
    if (Buffer.isBuffer(body)) return body;
    if (typeof body.transformToByteArray === 'function') {
      const bytes = await body.transformToByteArray();
      return Buffer.from(bytes);
    }
    const chunks: Buffer[] = [];
    for await (const chunk of body as AsyncIterable<Buffer | Uint8Array | string>) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  private async signPhotoUrl(photoUrl?: string | null): Promise<string | null> {
    if (!photoUrl) return null;
    if (!photoUrl.startsWith('r2/') || !this.s3Client) {
      return photoUrl;
    }
    try {
      const command = new GetObjectCommand({
        Bucket: this.bucketName,
        Key: photoUrl,
      });
      return await getSignedUrl(this.s3Client, command, { expiresIn: 3600 });
    } catch {
      return null;
    }
  }

  private async fetchStudentPhotoBuffer(photoUrl?: string | null): Promise<Buffer | null> {
    if (!photoUrl) return null;

    try {
      let buf: Buffer | null = null;
      if (photoUrl.startsWith('r2/') && this.s3Client) {
        const res = await this.s3Client.send(
          new GetObjectCommand({
            Bucket: this.bucketName,
            Key: photoUrl,
          }),
        );
        buf = await this.streamToBuffer(res.Body);
      } else if (photoUrl.startsWith('http://') || photoUrl.startsWith('https://')) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);
        try {
          const response = await fetch(photoUrl, { signal: controller.signal });
          if (response.ok) {
            const arrBuf = await response.arrayBuffer();
            buf = Buffer.from(arrBuf);
          }
        } finally {
          clearTimeout(timeout);
        }
      }

      if (buf && this.isSupportedPdfImage(buf)) {
        return buf;
      }
      return null;
    } catch (err: any) {
      this.logger.debug(`Falling back to initials monogram for photo (${err?.message || 'error'})`);
      return null;
    }
  }

  private async generateQrBuffer(student: any, branchId: string): Promise<Buffer | null> {
    try {
      const payload = JSON.stringify({
        id: student.id,
        enrollmentNumber: student.enrollmentNumber,
        branchId,
      });
      return await QRCode.toBuffer(payload, {
        type: 'png',
        width: 96,
        margin: 1,
        color: {
          dark: '#0F172A',
          light: '#FFFFFF',
        },
      });
    } catch (err: any) {
      this.logger.debug(`Failed to render QR PNG (${err?.message || 'error'})`);
      return null;
    }
  }

  private async prepareCardAssets(students: any[], branchId: string): Promise<PreparedCardAssets[]> {
    const chunkSize = 8;
    const results: PreparedCardAssets[] = [];
    for (let i = 0; i < students.length; i += chunkSize) {
      const chunk = students.slice(i, i + chunkSize);
      const chunkAssets = await Promise.all(
        chunk.map(async (student) => {
          const [photoBuffer, qrBuffer] = await Promise.all([
            this.fetchStudentPhotoBuffer(student.photoUrl),
            this.generateQrBuffer(student, branchId),
          ]);
          return { student, photoBuffer, qrBuffer };
        }),
      );
      results.push(...chunkAssets);
    }
    return results;
  }

  private async fetchBranchMeta(branchId: string) {
    const branchDelegate = (this.prisma as any).branch;
    const settingsDelegate = (this.prisma as any).instituteSettings;
    if (!branchDelegate?.findFirst) return null;
    const [branch, settings] = await Promise.all([
      branchDelegate.findFirst({
        where: { id: branchId },
        select: {
          id: true,
          name: true,
          code: true,
          address: true,
          contactPhone: true,
          email: true,
          city: true,
          state: true,
          zipCode: true,
        },
      }),
      settingsDelegate?.findUnique?.({ where: { branchId } }).catch(() => null) ??
        Promise.resolve(null),
    ]);
    if (!branch && !settings) return null;
    return {
      ...branch,
      displayName: settings?.displayName || branch?.name || 'NKC INSTITUTE',
      tagline: settings?.tagline || null,
      address: settings?.address || branch?.address || null,
      city: settings?.city || branch?.city || null,
      contactPhone: settings?.supportPhone || branch?.contactPhone || null,
      email: settings?.supportEmail || branch?.email || null,
      website: settings?.website || null,
    };
  }

  private buildFilterWhere(branchId: string, filterOrBatchId: string | BulkIdCardFilter) {
    const filter: BulkIdCardFilter =
      typeof filterOrBatchId === 'string'
        ? { batchId: filterOrBatchId }
        : filterOrBatchId || {};

    const andClauses: any[] = [];

    if (filter.batchId) {
      andClauses.push({
        enrollments: {
          some: { batchId: filter.batchId, status: 'ACTIVE' },
        },
      });
    }

    if (filter.sessionId) {
      andClauses.push({
        OR: [
          { sessionId: filter.sessionId },
          {
            enrollments: {
              some: { sessionId: filter.sessionId, status: 'ACTIVE' },
            },
          },
          {
            enrollments: {
              some: { status: 'ACTIVE', batch: { sessionId: filter.sessionId } },
            },
          },
        ],
      });
    }

    if (filter.courseId) {
      andClauses.push({
        OR: [
          { courseId: filter.courseId },
          {
            enrollments: {
              some: { status: 'ACTIVE', batch: { courseId: filter.courseId } },
            },
          },
        ],
      });
    }

    return {
      branchId,
      deletedAt: null,
      ...(filter.studentIds && filter.studentIds.length > 0
        ? { id: { in: filter.studentIds } }
        : {}),
      ...(andClauses.length > 0 ? { AND: andClauses } : {}),
    };
  }

  /**
   * Draws subtle corner crop ticks around each ID card for clean bulk trimming.
   */
  private drawCutGuides(doc: any, x: number, y: number, w: number, h: number) {
    const tick = 8;
    const gap = 3;
    doc.save().lineWidth(0.5).strokeColor('#cbd5e1');
    // Top-left
    doc.moveTo(x - gap - tick, y).lineTo(x - gap, y).stroke();
    doc.moveTo(x, y - gap - tick).lineTo(x, y - gap).stroke();
    // Top-right
    doc.moveTo(x + w + gap, y).lineTo(x + w + gap + tick, y).stroke();
    doc.moveTo(x + w, y - gap - tick).lineTo(x + w, y - gap).stroke();
    // Bottom-left
    doc.moveTo(x - gap - tick, y + h).lineTo(x - gap, y + h).stroke();
    doc.moveTo(x, y + h + gap).lineTo(x, y + h + gap + tick).stroke();
    // Bottom-right
    doc.moveTo(x + w + gap, y + h).lineTo(x + w + gap + tick, y + h).stroke();
    doc.moveTo(x + w, y + h + gap).lineTo(x + w, y + h + gap + tick).stroke();
    doc.restore();
  }

  /**
   * Helper to draw a single executive ID card at (x, y) coordinates.
   */
  private drawIdCard(
    doc: any,
    x: number,
    y: number,
    asset: PreparedCardAssets,
    branch: any,
  ) {
    const { student, photoBuffer, qrBuffer } = asset;
    const cardWidth = 240;
    const cardHeight = 350;

    // Crisp card frame & pure white background
    doc.save();
    doc.rect(x, y, cardWidth, cardHeight).fill('#ffffff');
    doc.lineWidth(0.75).rect(x, y, cardWidth, cardHeight).stroke('#cbd5e1');

    // Deep Slate Header + Emerald accent stripe
    doc.rect(x + 0.5, y + 0.5, cardWidth - 1, 56).fill('#0f172a');
    doc.rect(x + 0.5, y + 56.5, cardWidth - 1, 3).fill('#059669');

    // Institute & Branch Header Text
    doc
      .fillColor('#ffffff')
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(this.truncate((branch?.displayName || 'NKC INSTITUTE').toUpperCase(), 32), x + 10, y + 10, {
        width: cardWidth - 20,
        align: 'center',
      });

    const branchTitle = branch?.name
      ? `${branch.name}${branch.code ? ` (${branch.code})` : ''}`
      : 'Student Identity Pass';
    doc
      .fillColor('#6ee7b7')
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .text(this.truncate(branchTitle, 42), x + 10, y + 24, {
        width: cardWidth - 20,
        align: 'center',
      });

    const branchAddressParts = [branch?.address, branch?.city].filter(Boolean).join(', ');
    const branchSubLine = branchAddressParts
      ? this.truncate(branchAddressParts, 50)
      : branch?.contactPhone
        ? `Helpline: ${branch.contactPhone}`
        : branch?.tagline || 'Excellence in Education';
    doc
      .fillColor('#cbd5e1')
      .font('Helvetica')
      .fontSize(6.5)
      .text(branchSubLine, x + 10, y + 36, {
        width: cardWidth - 20,
        align: 'center',
      });

    if (branch?.contactPhone) {
      doc
        .fillColor('#94a3b8')
        .font('Helvetica')
        .fontSize(6)
        .text(`Tel: ${branch.contactPhone}`, x + 10, y + 45, {
          width: cardWidth - 20,
          align: 'center',
        });
    }

    // Student Photo or Emerald Initials Monogram (centered portrait)
    const photoW = 64;
    const photoH = 72;
    const photoX = x + (cardWidth - photoW) / 2;
    const photoY = y + 66;

    doc.rect(photoX - 1, photoY - 1, photoW + 2, photoH + 2).fill('#f8fafc');
    doc.lineWidth(0.75).rect(photoX - 1, photoY - 1, photoW + 2, photoH + 2).stroke('#cbd5e1');

    let photoRendered = false;
    if (photoBuffer) {
      try {
        doc.image(photoBuffer, photoX, photoY, {
          fit: [photoW, photoH],
          align: 'center',
          valign: 'center',
        });
        photoRendered = true;
      } catch (imgErr: any) {
        this.logger.debug(`PDFKit image embed skipped (${imgErr?.message || 'unsupported'})`);
      }
    }

    if (!photoRendered) {
      doc.rect(photoX, photoY, photoW, photoH).fill('#ecfdf5');
      const initials = `${(student.firstName || 'S').charAt(0)}${(student.lastName || '').charAt(0)}`.toUpperCase();
      doc
        .fillColor('#065f46')
        .font('Helvetica-Bold')
        .fontSize(20)
        .text(initials, photoX, photoY + 24, {
          width: photoW,
          align: 'center',
        });
    }

    // Student Name
    const fullName = this.truncate(`${student.firstName || ''} ${student.lastName || ''}`.trim(), 30);
    doc
      .fillColor('#0f172a')
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(fullName, x + 10, y + 144, {
        width: cardWidth - 20,
        align: 'center',
      });

    // Enrollment ID Badge
    const badgeW = 156;
    const badgeX = x + (cardWidth - badgeW) / 2;
    doc.roundedRect(badgeX, y + 159, badgeW, 15, 4).fill('#ecfdf5');
    doc
      .fillColor('#065f46')
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .text(`ID: ${student.enrollmentNumber || 'PENDING'}`, badgeX + 4, y + 163.5, {
        width: badgeW - 8,
        align: 'center',
      });

    // Structured Academic & Emergency Details
    const courseName =
      student.course?.name ||
      student.enrollments?.[0]?.batch?.course?.name ||
      'Unassigned';
    const batchName = student.enrollments?.[0]?.batch?.name || 'Unassigned';
    const sessionObj =
      student.session ||
      student.enrollments?.[0]?.session ||
      student.enrollments?.[0]?.batch?.session ||
      null;
    const sessionName = sessionObj?.name || 'N/A';
    const validThru = sessionObj?.endDate
      ? this.formatShortDate(sessionObj.endDate)
      : sessionName;
    const dobString = this.formatShortDate(student.dob);
    const bloodLabel = this.formatBloodGroup(student.bloodGroup);
    const emergencyPhone =
      student.emergencyContactPhone ||
      student.guardians?.[0]?.phone ||
      student.phone ||
      student.emergencyContact ||
      'N/A';
    const addressLine = [student.address, student.city, student.state, student.pincode]
      .filter(Boolean)
      .join(', ');

    const labelX = x + 14;
    const valueW = cardWidth - 28;
    let curY = y + 183;

    const drawField = (label: string, val: string, maxChars = 34) => {
      doc
        .fillColor('#64748b')
        .font('Helvetica-Bold')
        .fontSize(6.5)
        .text(`${label}:`, labelX, curY, { continued: true });
      doc
        .fillColor('#0f172a')
        .font('Helvetica')
        .fontSize(7.5)
        .text(` ${this.truncate(val, maxChars)}`, { width: valueW });
      curY += 13;
    };

    drawField('COURSE', courseName, 34);
    drawField('BATCH', batchName, 35);

    // Split line: Session & Blood Group
    doc
      .fillColor('#64748b')
      .font('Helvetica-Bold')
      .fontSize(6.5)
      .text('SESSION:', labelX, curY, { continued: true });
    doc
      .fillColor('#0f172a')
      .font('Helvetica')
      .fontSize(7.5)
      .text(` ${this.truncate(sessionName, 14)}   `, { continued: true });
    doc
      .fillColor('#64748b')
      .font('Helvetica-Bold')
      .fontSize(6.5)
      .text('BLOOD:', { continued: true });
    doc
      .fillColor('#991b1b')
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .text(` ${bloodLabel}`);
    curY += 13;

    // Split line: DOB & Emergency Phone
    doc
      .fillColor('#64748b')
      .font('Helvetica-Bold')
      .fontSize(6.5)
      .text('DOB:', labelX, curY, { continued: true });
    doc
      .fillColor('#0f172a')
      .font('Helvetica')
      .fontSize(7.5)
      .text(` ${dobString}   `, { continued: true });
    doc
      .fillColor('#64748b')
      .font('Helvetica-Bold')
      .fontSize(6.5)
      .text('SOS:', { continued: true });
    doc
      .fillColor('#0f172a')
      .font('Helvetica')
      .fontSize(7.5)
      .text(` ${this.truncate(emergencyPhone, 15)}`);
    curY += 13;

    if (addressLine) {
      doc
        .fillColor('#64748b')
        .font('Helvetica-Bold')
        .fontSize(6.5)
        .text('ADDRESS: ', labelX, curY, { continued: true });
      doc
        .fillColor('#334155')
        .font('Helvetica')
        .fontSize(7)
        .text(this.truncate(addressLine, 72), { width: valueW });
    }

    // Footer Verification Band with Validity, Signature Line, and QR Code
    const footerY = y + cardHeight - 56;
    doc.rect(x + 0.5, footerY, cardWidth - 1, 55.5).fill('#f8fafc');
    doc.moveTo(x, footerY).lineTo(x + cardWidth, footerY).lineWidth(0.75).stroke('#e2e8f0');

    doc
      .fillColor('#065f46')
      .font('Helvetica-Bold')
      .fontSize(7)
      .text(`VALID THRU: ${validThru}`, x + 12, footerY + 8, {
        width: 162,
      });

    if (branch?.email) {
      doc
        .fillColor('#64748b')
        .font('Helvetica')
        .fontSize(6)
        .text(this.truncate(branch.email, 32), x + 12, footerY + 19, {
          width: 162,
        });
    }

    doc
      .moveTo(x + 12, footerY + 39)
      .lineTo(x + 104, footerY + 39)
      .lineWidth(0.5)
      .stroke('#94a3b8');
    doc
      .fillColor('#475569')
      .font('Helvetica')
      .fontSize(6.5)
      .text('Authorized Signatory', x + 12, footerY + 42, {
        width: 100,
      });

    if (qrBuffer) {
      try {
        doc.image(qrBuffer, x + cardWidth - 52, footerY + 7, {
          width: 42,
          height: 42,
        });
      } catch {
        // Skip QR cleanly if image embedding ever fails
      }
    }

    doc.restore();
  }

  /**
   * Returns eligible students for ID Card preview & selective bulk printing.
   */
  async getEligibleStudents(branchId: string, filter: BulkIdCardFilter) {
    const where = this.buildFilterWhere(branchId, filter);
    const students = await this.prisma.student.findMany({
      where,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        enrollmentNumber: true,
        dob: true,
        bloodGroup: true,
        phone: true,
        emergencyContactPhone: true,
        address: true,
        city: true,
        state: true,
        pincode: true,
        photoUrl: true,
        course: { select: { id: true, name: true, code: true } },
        session: { select: { id: true, name: true, endDate: true } },
        enrollments: {
          where: { status: 'ACTIVE' },
          take: 1,
          select: {
            batch: { select: { id: true, name: true, course: { select: { id: true, name: true } } } },
            session: { select: { id: true, name: true, endDate: true } },
          },
        },
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      take: 250,
    });

    const signedUrls = await Promise.all(students.map((s) => this.signPhotoUrl(s.photoUrl)));
    return students.map((student, idx) => ({
      ...student,
      hasPhoto: Boolean(student.photoUrl),
      signedPhotoUrl: signedUrls[idx] ?? null,
    }));
  }

  /**
   * Generates a PDF ID Card for a single student with live R2 photo & QR verification.
   */
  async generateIdCard(branchId: string, studentId: string): Promise<Buffer> {
    const [student, branch] = await Promise.all([
      this.prisma.student.findFirst({
        where: { id: studentId, branchId, deletedAt: null },
        include: {
          course: { select: { id: true, name: true, code: true } },
          session: { select: { id: true, name: true, endDate: true } },
          guardians: {
            where: { isPrimary: true },
            take: 1,
            select: { name: true, phone: true },
          },
          enrollments: {
            include: {
              session: { select: { id: true, name: true, endDate: true } },
              batch: {
                include: {
                  course: { select: { id: true, name: true, code: true } },
                  session: { select: { id: true, name: true, endDate: true } },
                },
              },
            },
            where: { status: 'ACTIVE' },
            take: 1,
          },
        },
      }),
      this.fetchBranchMeta(branchId),
    ]);

    if (!student) {
      throw new NotFoundException('Student not found in this branch.');
    }

    const [asset] = await this.prepareCardAssets([student], branchId);

    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ margin: 50, size: 'A4' });
        const buffers: Buffer[] = [];

        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));

        const startX = (595 - 240) / 2;
        const startY = 70;

        this.drawCutGuides(doc, startX, startY, 240, 350);
        this.drawIdCard(doc, startX, startY, asset, branch);

        doc.end();
      } catch (err) {
        this.logger.error('Failed to generate ID card PDF', err);
        reject(err);
      }
    });
  }

  /**
   * Bulk generates ID cards in a 2x2 A4 grid by batchId string OR session/course/batch/studentIds filter.
   */
  async bulkGenerateIdCards(
    branchId: string,
    batchIdOrFilter: string | BulkIdCardFilter,
  ): Promise<Buffer> {
    const where = this.buildFilterWhere(branchId, batchIdOrFilter);
    const batchIdFilter =
      typeof batchIdOrFilter === 'string' ? batchIdOrFilter : batchIdOrFilter?.batchId;

    const [students, branch] = await Promise.all([
      this.prisma.student.findMany({
        where,
        include: {
          course: { select: { id: true, name: true, code: true } },
          session: { select: { id: true, name: true, endDate: true } },
          guardians: {
            where: { isPrimary: true },
            take: 1,
            select: { name: true, phone: true },
          },
          enrollments: {
            include: {
              session: { select: { id: true, name: true, endDate: true } },
              batch: {
                include: {
                  course: { select: { id: true, name: true, code: true } },
                  session: { select: { id: true, name: true, endDate: true } },
                },
              },
            },
            where: batchIdFilter
              ? { batchId: batchIdFilter, status: 'ACTIVE' }
              : { status: 'ACTIVE' },
            take: 1,
          },
        },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
        take: 250,
      }),
      this.fetchBranchMeta(branchId),
    ]);

    if (!students.length) {
      throw new NotFoundException('No active students found matching the selected ID card filters.');
    }

    const assets = await this.prepareCardAssets(students, branchId);

    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ margin: 40, size: 'A4' });
        const buffers: Buffer[] = [];

        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));

        const marginX = 40;
        const marginY = 40;
        const cardWidth = 240;
        const cardHeight = 350;
        const gapX = 35;
        const gapY = 40;

        let index = 0;
        for (const asset of assets) {
          const pageIndex = index % 4;
          if (index > 0 && pageIndex === 0) {
            doc.addPage();
          }

          const col = pageIndex % 2;
          const row = Math.floor(pageIndex / 2);
          const x = marginX + col * (cardWidth + gapX);
          const y = marginY + row * (cardHeight + gapY);

          this.drawCutGuides(doc, x, y, cardWidth, cardHeight);
          this.drawIdCard(doc, x, y, asset, branch);

          index += 1;
        }

        doc.end();
      } catch (err) {
        this.logger.error('Failed to bulk generate ID card PDFs', err);
        reject(err);
      }
    });
  }
}
