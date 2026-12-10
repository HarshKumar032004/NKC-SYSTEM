import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Cron } from '@nestjs/schedule';

@Injectable()
export class PrivacyService {
  private readonly logger = new Logger(PrivacyService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * DPDP Compliance / Data Retention Inspection.
   * NOTE: Per non-negotiable institute policy, `leads` and `audit_logs` are
   * permanently retained and MUST NEVER be purged or hard-deleted by any cron job.
   */
  @Cron('0 0 1 * *') // Run at midnight on the first day of every month
  async enforceDataRetentionPolicy() {
    this.logger.log(
      'Running monthly retention check (leads and audit_logs are permanently retained; 0 rows deleted).',
    );
  }

  /**
   * DPDP Data Portability
   * Exports a user's complete PII payload in JSON format.
   */
  async exportStudentPii(studentId: string, branchId: string) {
    this.logger.log(`Exporting PII for student ${studentId}`);
    
    const student = await this.prisma.student.findFirst({
      where: {
        id: studentId,
        branchId,
        deletedAt: null,
      },
      include: {
        guardians: true,
        enrollments: {
          include: {
            batch: { select: { name: true } }
          }
        },
        attendanceRecords: {
          select: { date: true, status: true, remarks: true }
        },
        examResults: {
          select: { marksObtained: true, remarks: true, subject: { select: { name: true } } }
        }
      }
    });

    if (!student) {
      throw new NotFoundException('Student not found or access denied.');
    }

    return {
      personalInfo: {
        id: student.id,
        firstName: student.firstName,
        lastName: student.lastName,
        dateOfBirth: student.dob,
        gender: student.gender,
        bloodGroup: student.bloodGroup,
        category: student.category,
        nationality: student.nationality,
        email: student.email,
        phone: student.phone,
        address: student.address,
        city: student.city,
        state: student.state,
        pincode: student.pincode,
        emergencyContactName: student.emergencyContactName,
        emergencyContactPhone: student.emergencyContactPhone,
        previousSchool: student.previousSchool,
      },
      guardians: student.guardians.map((g: any) => ({
        firstName: g.firstName,
        lastName: g.lastName,
        relation: g.relation,
        phone: g.phone,
        email: g.email
      })),
      enrollments: student.enrollments.map((e: any) => e.batch.name),
      attendanceHistory: student.attendanceRecords,
      examHistory: student.examResults
    };
  }
}
