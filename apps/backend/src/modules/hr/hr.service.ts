import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PayrollStatus, DayOfWeek, Prisma } from '@prisma/client';
import { parse, differenceInMinutes, getDaysInMonth } from 'date-fns';
import { checkPwnedPassword } from '../../utils/pwned-password.util';
import { CreateTeacherDto, UpdatePayrollDto, UpdateTeacherDto } from './dto/hr.dto';

@Injectable()
export class HrService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Calculate total minutes a teacher is scheduled to teach in a given month.
   */
  async getTeacherWorkload(teacherId: string, branchId: string, month: number, year: number): Promise<number> {
    const sessions = await this.prisma.timetableSession.findMany({
      where: { teacherId, branchId },
    });

    if (!sessions.length) return 0;

    const startDate = new Date(Date.UTC(year, month - 1, 1));
    const endDate = new Date(Date.UTC(year, month, 0)); // last day of month

    // Find all attendance records for this branch in this month
    const attendanceRecords = await this.prisma.attendanceRecord.findMany({
      where: {
        branchId,
        date: {
          gte: startDate,
          lte: endDate,
        }
      },
      select: {
        batchId: true,
        date: true
      },
      distinct: ['batchId', 'date']
    });

    // Create a Set of "YYYY-MM-DD_batchId" for fast lookup
    const completedClasses = new Set(
      attendanceRecords.map(r => `${r.date.toISOString().split('T')[0]}_${r.batchId}`)
    );

    let totalMinutes = 0;
    const daysInMonth = getDaysInMonth(new Date(year, month - 1));

    // Map Prisma DayOfWeek enum to JS getDay() integer (0=Sun, 1=Mon, ..., 6=Sat)
    const dayMap: Record<DayOfWeek, number> = {
      SUNDAY: 0,
      MONDAY: 1,
      TUESDAY: 2,
      WEDNESDAY: 3,
      THURSDAY: 4,
      FRIDAY: 5,
      SATURDAY: 6,
    };

    sessions.forEach((session) => {
      const start = parse(session.startTime, 'HH:mm', new Date());
      const end = parse(session.endTime, 'HH:mm', new Date());
      
      const durationMinutes = differenceInMinutes(end, start);
      if (durationMinutes <= 0) return;

      const jsDay = dayMap[session.dayOfWeek];

      for (let day = 1; day <= daysInMonth; day++) {
        // Construct date as UTC midnight to match Prisma's @db.Date parsing
        const date = new Date(Date.UTC(year, month - 1, day));
        
        if (date.getUTCDay() === jsDay) {
          const dateStr = date.toISOString().split('T')[0];
          const key = `${dateStr}_${session.batchId}`;
          if (completedClasses.has(key)) {
            totalMinutes += durationMinutes;
          }
        }
      }
    });

    return totalMinutes;
  }

  /**
   * Automatically calculate and generate payroll records for all teachers for a specific month.
   */
  async generatePayroll(branchId: string, month: number, year: number) {
    const teachers = await this.prisma.teacherProfile.findMany({
      where: {
        branchId,
        OR: [
          { user: { isActive: true } },
          { userId: null }
        ]
      },
    });

    let processedCount = 0;

    for (const teacher of teachers) {
      // Check if payroll already exists
      const existing = await this.prisma.payrollRecord.findUnique({
        where: {
          teacherId_month_year: { teacherId: teacher.id, month, year }
        }
      });

      if (existing && existing.status !== PayrollStatus.PENDING) {
        continue; // Skip already processed/paid
      }

      let amountPaid = teacher.baseSalary; // Base salary logic (per month)

      if (teacher.hourlyRate > 0) {
        // Hourly rate logic
        const totalMinutes = await this.getTeacherWorkload(teacher.id, branchId, month, year);
        amountPaid = Math.floor((totalMinutes / 60) * teacher.hourlyRate);
      }

      const payrollData = {
        teacherId: teacher.id,
        branchId,
        month,
        year,
        amountPaid,
        bonus: 0,
        deductions: 0,
        status: PayrollStatus.PENDING,
      };

      if (existing) {
        await this.prisma.payrollRecord.update({
          where: { id: existing.id },
          data: payrollData,
        });
      } else {
        await this.prisma.payrollRecord.create({
          data: payrollData,
        });
      }
      processedCount++;
    }

    return {
      count: processedCount,
      processedCount,
      message: `Successfully generated payroll for ${processedCount} teachers.`
    };
  }

  /**
   * Get list of teacher profiles
   */
  async getTeachers(branchId: string) {
    return this.prisma.teacherProfile.findMany({
      where: { branchId },
      take: 100,
      include: {
        user: {
          select: { id: true, email: true, isActive: true },
        },
        teacherSubjects: {
          include: { subject: true }
        },
        payrollRecords: true
      }
    });
  }

  /**
   * Create a new teacher (creates User and TeacherProfile)
   */
  async createTeacher(branchId: string, data: CreateTeacherDto) {
    // 1. Get the FACULTY role
    const role = await this.prisma.role.findUnique({
      where: { name: 'FACULTY' } 
    });

    if (!role) {
      throw new BadRequestException('Teacher role not found in system.');
    }

    if (data.createAccount) {
      if (!data.email || !data.password) {
        throw new BadRequestException('Email and password are required to create an account.');
      }
      const isPwned = await checkPwnedPassword(data.password);
      if (isPwned) {
        throw new BadRequestException('This password has been exposed in a data breach. Please choose a different, secure password.');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      let user = null;

      if (data.createAccount && data.email && data.password) {
        const argon2 = require('argon2');
        const passwordHash = await argon2.hash(data.password);

        user = await tx.user.create({
          data: {
            email: data.email,
            passwordHash,
            roleId: role.id,
            branchId,
            isActive: true
          }
        });
      }

      const teacherProfile = await tx.teacherProfile.create({
        data: {
          userId: user?.id || null,
          branchId,
          name: data.name,
          phone: data.phone || null,
          address: data.address || null,
          specialization: data.specialization || null,
          qualification: data.qualification || null,
          baseSalary: data.baseSalary ?? 0,
          hourlyRate: data.hourlyRate ?? 0,
          joiningDate: (data.joiningDate || data.joinDate) ? new Date((data.joiningDate || data.joinDate)!) : new Date(),
        }
      });

      return { user, teacherProfile };
    });
  }

  /**
   * Get specific teacher details
   */
  async getTeacherById(branchId: string, id: string) {
    const teacher = await this.prisma.teacherProfile.findFirst({
      where: { id, branchId },
      include: {
        user: {
          select: { id: true, email: true, isActive: true },
        },
        teacherSubjects: {
          include: { subject: true }
        },
        payrollRecords: {
          orderBy: [{ year: 'desc' }, { month: 'desc' }]
        }
      }
    });

    if (!teacher) throw new NotFoundException('Teacher not found');
    return teacher;
  }

  /**
   * Update a branch-scoped teacher profile
   */
  async updateTeacher(branchId: string, id: string, data: UpdateTeacherDto) {
    const existing = await this.prisma.teacherProfile.findFirst({
      where: { id, branchId },
      select: { id: true },
    });

    if (!existing) throw new NotFoundException('Teacher not found');

    const updateData: Prisma.TeacherProfileUpdateInput = {};
    if (data.name !== undefined) updateData.name = data.name.trim();
    if (data.phone !== undefined) updateData.phone = data.phone.trim() || null;
    if (data.address !== undefined) updateData.address = data.address.trim() || null;
    if (data.specialization !== undefined) updateData.specialization = data.specialization.trim() || null;
    if (data.baseSalary !== undefined) updateData.baseSalary = data.baseSalary;
    if (data.hourlyRate !== undefined) updateData.hourlyRate = data.hourlyRate;

    return this.prisma.teacherProfile.update({
      where: { id: existing.id },
      data: updateData,
      include: {
        user: {
          select: { id: true, email: true, isActive: true },
        },
        teacherSubjects: {
          include: { subject: true },
        },
        payrollRecords: {
          orderBy: [{ year: 'desc' }, { month: 'desc' }],
        },
      },
    });
  }

  /**
   * Update a payroll record (bonus, deductions, status)
   */
  async updatePayrollRecord(branchId: string, id: string, data: UpdatePayrollDto) {
    const payroll = await this.prisma.payrollRecord.findFirst({
      where: { id, branchId }
    });
    
    if (!payroll) throw new NotFoundException('Payroll record not found');

    if (payroll.status === PayrollStatus.PAID) {
      throw new BadRequestException('Cannot modify a payroll record that has already been PAID.');
    }

    const updateData: Prisma.PayrollRecordUpdateInput = {};
    if (data.bonus !== undefined) {
      updateData.bonus = data.bonus;
    }
    if (data.deductions !== undefined) {
      updateData.deductions = data.deductions;
    }
    if (data.status !== undefined) {
      updateData.status = data.status;
      if (data.status === PayrollStatus.PAID) {
        updateData.paymentDate = new Date();
      }
    }

    return this.prisma.payrollRecord.update({
      where: { id },
      data: updateData
    });
  }
}
