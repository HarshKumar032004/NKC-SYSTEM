import { Injectable } from '@nestjs/common';
// @ts-ignore
import { AbilityBuilder } from '@casl/ability';
// @ts-ignore
import { createPrismaAbility, PrismaQuery, Subjects } from '@casl/prisma';
import { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { Action } from './action.enum';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  getCachedRolePermissions,
  setCachedRolePermissions,
} from '../common/cache/hot-lookup-cache';

// Use @casl/prisma Subjects helper to extract all Prisma models as subjects
type AppSubjects =
  | 'all'
  | 'Report'
  | Subjects<{
  User: Prisma.UserDelegate;
  Role: Prisma.RoleDelegate;
  Permission: Prisma.PermissionDelegate;
  RolePermission: Prisma.RolePermissionDelegate;
  Branch: Prisma.BranchDelegate;
  AcademicSession: Prisma.AcademicSessionDelegate;
  Lead: Prisma.LeadDelegate;
  LeadFollowUp: Prisma.LeadFollowUpDelegate;
  Student: Prisma.StudentDelegate;
  Document: Prisma.DocumentDelegate;
  Guardian: Prisma.GuardianDelegate;
  Course: Prisma.CourseDelegate;
  Batch: Prisma.BatchDelegate;
  Enrollment: Prisma.EnrollmentDelegate;
  AttendanceRecord: Prisma.AttendanceRecordDelegate;
  Exam: Prisma.ExamDelegate;
  ExamSubject: Prisma.ExamSubjectDelegate;
  ExamResult: Prisma.ExamResultDelegate;
  GradeScale: Prisma.GradeScaleDelegate;
  FeeInvoice: Prisma.FeeInvoiceDelegate;
  FeeStructure: Prisma.FeeStructureDelegate;
  FeeInstallment: Prisma.FeeInstallmentDelegate;
  PaymentTransaction: Prisma.PaymentTransactionDelegate;
  Receipt: Prisma.ReceiptDelegate;
  ReceiptSequence: Prisma.ReceiptSequenceDelegate;
  BankAccount: Prisma.BankAccountDelegate;
  BankAccountTransaction: Prisma.BankAccountTransactionDelegate;
  CashTransaction: Prisma.CashTransactionDelegate;
  FeePaymentSplit: Prisma.FeePaymentSplitDelegate;
  Room: Prisma.RoomDelegate;
  TimetableSession: Prisma.TimetableSessionDelegate;
  Notice: Prisma.NoticeDelegate;
  Notification: Prisma.NotificationDelegate;
  NotificationTemplate: Prisma.NotificationTemplateDelegate;
  Subject: Prisma.SubjectDelegate;
  TeacherProfile: Prisma.TeacherProfileDelegate;
  TeacherSubject: Prisma.TeacherSubjectDelegate;
  PayrollRecord: Prisma.PayrollRecordDelegate;
  InventoryItem: Prisma.InventoryItemDelegate;
  InventoryIssuance: Prisma.InventoryIssuanceDelegate;
  InventoryPurchase: Prisma.InventoryPurchaseDelegate;
  AdmissionKitItem: Prisma.AdmissionKitItemDelegate;
  StockTransaction: Prisma.StockTransactionDelegate;
  MaterialIssue: Prisma.MaterialIssueDelegate;
  MaintenanceExpense: Prisma.MaintenanceExpenseDelegate;
  Employee: Prisma.EmployeeDelegate;
  EmployeeDocument: Prisma.EmployeeDocumentDelegate;
  InstituteSettings: Prisma.InstituteSettingsDelegate;
  StudentHostelStay: Prisma.StudentHostelStayDelegate;
  StudentFineComplaint: Prisma.StudentFineComplaintDelegate;
  WhatsappTemplate: Prisma.WhatsappTemplateDelegate;
  WhatsappLog: Prisma.WhatsappLogDelegate;
  AuditLog: Prisma.AuditLogDelegate;
}>;

export type AppAbility = ReturnType<typeof createPrismaAbility<[Action | string, AppSubjects]>>;

@Injectable()
export class CaslAbilityFactory {
  constructor(private prisma: PrismaService) {}

  async createForUser(user: JwtPayload): Promise<AppAbility> {
    const { can, build } = new AbilityBuilder<AppAbility>(createPrismaAbility);

    if (user.role === 'SUPER_ADMIN') {
      // 10.2: SuperAdmin bypasses branch isolation by design.
      // NOTE: Ensure SuperAdmin accounts are audited quarterly.
      // MFA must be strictly enforced via Auth/Identity provider for all SUPER_ADMIN accounts.
      can('manage', 'all');
    } else {
      let permissions = getCachedRolePermissions(this.prisma, user.role);

      if (!permissions) {
        const roleData = await this.prisma.role.findUnique({
          where: { name: user.role },
          include: {
            permissions: {
              include: { permission: true },
            },
          },
        });
        permissions =
          roleData?.permissions.map((rp) => ({
            action: rp.permission.action,
            resource: rp.permission.resource,
          })) ?? [];
        if (roleData) {
          setCachedRolePermissions(this.prisma, user.role, permissions);
        }
      }

      for (const rolePerm of permissions) {
        const action = rolePerm.action as Action;
        const resourceString = rolePerm.resource;
          
          const resourceMap: Record<string, string | string[]> = {
            'users': 'User',
            'roles': 'Role',
            'permissions': 'Permission',
            'branches': 'Branch',
            'academic_sessions': 'AcademicSession',
            'sessions': 'AcademicSession',
            'leads': 'Lead',
            'students': ['Student', 'StudentHostelStay', 'StudentFineComplaint'],
            'guardians': 'Guardian',
            'documents': 'Document',
            'courses': 'Course',
            'batches': 'Batch',
            'enrollments': 'Enrollment',
            'attendance': 'AttendanceRecord',
            'exams': 'Exam',
            'grades': 'ExamResult',
            'fees': ['FeeInvoice', 'FeeStructure', 'FeeInstallment', 'PaymentTransaction', 'Receipt', 'FeePaymentSplit', 'ReceiptSequence'],
            'payments': ['PaymentTransaction', 'Receipt', 'FeePaymentSplit'],
            'bank_accounts': ['BankAccount', 'BankAccountTransaction'],
            'cash_ledger': 'CashTransaction',
            'rooms': 'Room',
            'timetable': 'TimetableSession',
            'notices': 'Notice',
            'notifications': 'Notification',
            'subjects': 'Subject',
            'teachers': 'TeacherProfile',
            'employees': ['Employee', 'EmployeeDocument'],
            'payroll': 'PayrollRecord',
            'inventory': ['InventoryItem', 'InventoryIssuance', 'InventoryPurchase', 'AdmissionKitItem', 'StockTransaction', 'MaterialIssue'],
            'stock': 'StockTransaction',
            'expenses': 'MaintenanceExpense',
            'settings': 'InstituteSettings',
            'reports': 'Report',
            'audit_logs': 'AuditLog',
            'whatsapp': ['WhatsappTemplate', 'WhatsappLog'],
          };
          
          const mappedResource = resourceMap[resourceString] || resourceString;
          const resources = Array.isArray(mappedResource) ? mappedResource : [mappedResource];

          // Tenant Isolation: Attach branchId for isolated access
          // We omit 'Branch' entity itself from branch isolation to avoid circular edge cases 
          // or we can allow them to read their own branch
          for (const res of resources) {
            const resource = res as Exclude<AppSubjects, 'all'>;
            if (resource === 'Branch') {
              can(action, resource, { id: user.branchId } as any);
            } else if (resource === 'BankAccount' || resource === 'ReceiptSequence') {
              can(action, resource, { branchId: user.branchId } as any);
              can(action, resource, { branchId: null } as any);
            } else {
              can(action, resource, { branchId: user.branchId } as any);
            }
          }
      }
    }

    return build();
  }
}
