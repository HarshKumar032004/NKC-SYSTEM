/**
 * NKC IMS — Prisma Seed Script
 *
 * Seeds:
 *  1. System & Institute Staff Roles (SUPER_ADMIN, BRANCH_ADMIN, FACULTY, TEACHER, COUNSELOR, ACCOUNTANT, RECEPTIONIST, STAFF, STUDENT)
 *  2. Default Permissions (CRUD + Export + Manage per resource)
 *  3. Authoritative Role ↔ Permission mappings
 *  4. Sample Branch (NKC Main Campus)
 *  5. Default Academic Session (2026-27)
 *  6. Root Super Admin + Sample Staff users with profile details
 *
 * Run: pnpm --filter @nkc/backend prisma:seed
 */

import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient({
  datasources: {
    db: { url: process.env.DIRECT_URL || process.env.DATABASE_URL },
  },
});

// ─── Constants ────────────────────────────────────────────────────────────────

const RESOURCES = [
  'branches',
  'users',
  'roles',
  'permissions',
  'academic_sessions',
  'sessions',
  'leads',
  'students',
  'guardians',
  'documents',
  'courses',
  'batches',
  'enrollments',
  'attendance',
  'exams',
  'grades',
  'fees',
  'payments',
  'bank_accounts',
  'cash_ledger',
  'rooms',
  'timetable',
  'notices',
  'notifications',
  'subjects',
  'teachers',
  'employees',
  'payroll',
  'inventory',
  'stock',
  'expenses',
  'settings',
  'reports',
  'audit_logs',
  'whatsapp',
] as const;

const ACTIONS = ['create', 'read', 'update', 'delete', 'export', 'manage'] as const;

type Resource = (typeof RESOURCES)[number];
type Action = (typeof ACTIONS)[number];
type PermissionKey = `${Resource}:${Action}`;

function expandCrudManage(resource: Resource, includeExport = false): PermissionKey[] {
  const keys: PermissionKey[] = [
    `${resource}:create`,
    `${resource}:read`,
    `${resource}:update`,
    `${resource}:delete`,
    `${resource}:manage`,
  ];
  if (includeExport) {
    keys.push(`${resource}:export`);
  }
  return keys;
}

const TEACHER_PERMISSIONS: PermissionKey[] = [
  'students:read',
  'guardians:read',
  'courses:read',
  'batches:read',
  'academic_sessions:read',
  'sessions:read',
  'rooms:read',
  'timetable:read',
  'subjects:read',
  'attendance:create',
  'attendance:read',
  'attendance:update',
  'exams:read',
  'exams:update',
  'grades:create',
  'grades:read',
  'grades:update',
  'notices:create',
  'notices:read',
  'notifications:read',
  'whatsapp:create',
  'whatsapp:read',
];

// ─── Role definitions: which resource.action each role may use ────────────────

const ROLE_PERMISSIONS: Record<string, PermissionKey[]> = {
  SUPER_ADMIN: RESOURCES.flatMap((r) => ACTIONS.map((a) => `${r}:${a}` as PermissionKey)),

  BRANCH_ADMIN: [
    'branches:read',
    'roles:read',
    ...expandCrudManage('users'),
    ...expandCrudManage('academic_sessions'),
    ...expandCrudManage('sessions'),
    ...expandCrudManage('leads'),
    ...expandCrudManage('students'),
    ...expandCrudManage('guardians'),
    ...expandCrudManage('documents'),
    ...expandCrudManage('courses'),
    ...expandCrudManage('batches'),
    ...expandCrudManage('enrollments'),
    ...expandCrudManage('attendance'),
    ...expandCrudManage('exams'),
    ...expandCrudManage('grades'),
    ...expandCrudManage('fees', true),
    ...expandCrudManage('payments'),
    ...expandCrudManage('bank_accounts'),
    ...expandCrudManage('cash_ledger'),
    ...expandCrudManage('rooms'),
    ...expandCrudManage('timetable'),
    ...expandCrudManage('notices'),
    ...expandCrudManage('notifications'),
    ...expandCrudManage('subjects'),
    ...expandCrudManage('teachers'),
    ...expandCrudManage('employees'),
    ...expandCrudManage('payroll'),
    ...expandCrudManage('inventory'),
    ...expandCrudManage('stock'),
    ...expandCrudManage('expenses'),
    ...expandCrudManage('settings'),
    ...expandCrudManage('whatsapp', true),
    'reports:read',
    'reports:export',
    'audit_logs:read',
    'audit_logs:export',
  ],

  FACULTY: [...TEACHER_PERMISSIONS],

  TEACHER: [...TEACHER_PERMISSIONS],

  COUNSELOR: [
    'leads:create',
    'leads:read',
    'leads:update',
    'leads:delete',
    'students:create',
    'students:read',
    'students:update',
    'guardians:create',
    'guardians:read',
    'guardians:update',
    'documents:create',
    'documents:read',
    'documents:update',
    'courses:read',
    'batches:read',
    'academic_sessions:read',
    'sessions:read',
    'enrollments:create',
    'enrollments:read',
    'enrollments:update',
    'fees:read',
    'notices:read',
    'notifications:read',
    'whatsapp:create',
    'whatsapp:read',
  ],

  ACCOUNTANT: [
    'branches:read',
    'roles:read',
    'users:create',
    'users:read',
    'users:update',
    'leads:create',
    'leads:read',
    'leads:update',
    'students:create',
    'students:read',
    'students:update',
    'guardians:create',
    'guardians:read',
    'guardians:update',
    'documents:create',
    'documents:read',
    'documents:update',
    'enrollments:create',
    'enrollments:read',
    'enrollments:update',
    'courses:read',
    'batches:read',
    'academic_sessions:read',
    'sessions:read',
    ...expandCrudManage('fees', true),
    'payments:create',
    'payments:read',
    'payments:update',
    ...expandCrudManage('bank_accounts'),
    ...expandCrudManage('cash_ledger'),
    'teachers:create',
    'teachers:read',
    'teachers:update',
    'employees:create',
    'employees:read',
    'employees:update',
    'payroll:create',
    'payroll:read',
    'payroll:update',
    'payroll:manage',
    'inventory:create',
    'inventory:read',
    'inventory:update',
    'stock:create',
    'stock:read',
    'stock:update',
    'expenses:create',
    'expenses:read',
    'expenses:update',
    'reports:read',
    'reports:export',
    'notices:read',
    'notifications:read',
    'whatsapp:create',
    'whatsapp:read',
  ],

  RECEPTIONIST: [
    'leads:create',
    'leads:read',
    'leads:update',
    'students:create',
    'students:read',
    'students:update',
    'guardians:create',
    'guardians:read',
    'guardians:update',
    'documents:create',
    'documents:read',
    'documents:update',
    'courses:read',
    'batches:read',
    'academic_sessions:read',
    'sessions:read',
    'rooms:read',
    'timetable:read',
    'fees:create',
    'fees:read',
    'fees:update',
    'notices:read',
    'notifications:read',
    'whatsapp:create',
    'whatsapp:read',
  ],

  STAFF: [
    'branches:read',
    'students:read',
    'students:update',
    'leads:create',
    'leads:read',
    'leads:update',
    'courses:read',
    'batches:read',
    'academic_sessions:read',
    'sessions:read',
    'rooms:read',
    'timetable:read',
    'fees:create',
    'fees:read',
    'fees:update',
    'inventory:create',
    'inventory:read',
    'inventory:update',
    'stock:create',
    'stock:read',
    'stock:update',
    'reports:read',
    'notices:read',
    'notifications:read',
    'whatsapp:create',
    'whatsapp:read',
  ],

  STUDENT: [
    'students:read',
    'attendance:read',
    'grades:read',
    'fees:read',
    'notices:read',
    'courses:read',
    'batches:read',
  ],
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain);
}

// ─── Seed Roles ───────────────────────────────────────────────────────────────

async function seedRoles() {
  console.log('  → Seeding roles...');
  const roles = [
    { name: 'SUPER_ADMIN', description: 'Full system access across all branches', isSystem: true },
    { name: 'BRANCH_ADMIN', description: 'Full management access within assigned branch', isSystem: true },
    { name: 'FACULTY', description: 'Teaching staff access', isSystem: true },
    { name: 'TEACHER', description: 'Teaching faculty access', isSystem: true },
    { name: 'COUNSELOR', description: 'Admissions and student counseling access', isSystem: true },
    { name: 'ACCOUNTANT', description: 'Finance, fees, payroll, and expense management access', isSystem: true },
    { name: 'RECEPTIONIST', description: 'Front desk admissions, students, timetable, and fee desk access', isSystem: true },
    { name: 'STAFF', description: 'Administrative and operations staff access', isSystem: true },
    { name: 'STUDENT', description: 'Legacy student role (disabled from ERP portal access)', isSystem: true },
  ];

  const created: Record<string, string> = {};
  for (const role of roles) {
    const r = await prisma.role.upsert({
      where: { name: role.name },
      update: { description: role.description },
      create: role,
    });
    created[r.name] = r.id;
    console.log(`     ✓ Role: ${r.name}`);
  }
  return created;
}

// ─── Seed Permissions ─────────────────────────────────────────────────────────

async function seedPermissions() {
  console.log('  → Seeding permissions...');
  const created: Record<string, string> = {};

  for (const resource of RESOURCES) {
    for (const action of ACTIONS) {
      const p = await prisma.permission.upsert({
        where: { resource_action: { resource, action } },
        update: {},
        create: {
          resource,
          action,
          description: `${action} on ${resource}`,
        },
      });
      created[`${resource}:${action}`] = p.id;
    }
  }

  console.log(`     ✓ ${Object.keys(created).length} permissions upserted`);
  return created;
}

// ─── Wire Role ↔ Permissions ──────────────────────────────────────────────────

async function seedRolePermissions(
  roleIds: Record<string, string>,
  permIds: Record<string, string>,
) {
  console.log('  → Wiring role-permissions...');

  for (const [roleName, permKeys] of Object.entries(ROLE_PERMISSIONS)) {
    const roleId = roleIds[roleName];
    if (!roleId) continue;

    // Replace existing role_permissions so stale permissions do not linger
    await prisma.rolePermission.deleteMany({ where: { roleId } });

    const data = permKeys
      .map((key) => permIds[key])
      .filter((permissionId): permissionId is string => Boolean(permissionId))
      .map((permissionId) => ({ roleId, permissionId }));

    if (data.length > 0) {
      await prisma.rolePermission.createMany({
        data,
        skipDuplicates: true,
      });
    }
    console.log(`     ✓ ${roleName}: ${data.length} permissions assigned`);
  }
}

// ─── Seed Branch ──────────────────────────────────────────────────────────────

async function seedBranch() {
  console.log('  → Seeding sample branch...');
  const branch = await prisma.branch.upsert({
    where: { code: 'NKC-MAIN' },
    update: {},
    create: {
      name: 'NKC Main Campus',
      code: 'NKC-MAIN',
      address: '123 Education Road, Knowledge City, KN 400001',
      contactPhone: '+91-9800000001',
      email: 'admin@nkc.edu.in',
      hostelFee: 50000.0,
      messFee: 30000.0,
      settings: {
        academicYear: '2025-2026',
        timezone: 'Asia/Kolkata',
        currency: 'INR',
        workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'],
      },
    },
  });
  console.log(`     ✓ Branch: ${branch.name} (${branch.code})`);
  return branch;
}

// ─── Seed Users ───────────────────────────────────────────────────────────────

async function seedUsers(
  branchId: string,
  roleIds: Record<string, string>,
) {
  console.log('  → Seeding users...');

  const users = [
    {
      email: 'superadmin@nkc.edu.in',
      password: 'SuperAdmin@2026!',
      roleName: 'SUPER_ADMIN',
      label: 'Root Super Admin',
      name: 'NKC Super Admin',
      phone: '+91-9800000000',
      designation: 'Director & Super Admin',
      mfaSecret: 'UC3J7KMJCTY7XZVM4VDD6Z2RAODBBFE5',
    },
    {
      email: 'branchadmin@nkc.edu.in',
      password: 'BranchAdmin@2026!',
      roleName: 'BRANCH_ADMIN',
      label: 'Branch Admin',
      name: 'NKC Branch Admin',
      phone: '+91-9800000001',
      designation: 'Campus Administrator',
    },
    {
      email: 'faculty@nkc.edu.in',
      password: 'FacultyUser@2026!',
      roleName: 'FACULTY',
      label: 'Sample Faculty',
      name: 'Prof. Ananya Verma',
      phone: '+91-9800000002',
      designation: 'Senior Physics Faculty',
    },
    {
      email: 'student@nkc.edu.in',
      password: 'StudentUser@2026!',
      roleName: 'STUDENT',
      label: 'Sample Student',
      name: 'Aarav Sharma',
      phone: '+91-9800000003',
      designation: 'Student',
    },
  ];

  const created: Record<string, string> = {};
  for (const u of users) {
    const roleId = roleIds[u.roleName];
    if (!roleId) continue;

    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: {
        name: u.name,
        phone: u.phone,
        designation: u.designation,
        mfaSecret: (u as any).mfaSecret || null,
        mfaEnabled: Boolean((u as any).mfaSecret),
      },
      create: {
        email: u.email,
        name: u.name,
        phone: u.phone,
        designation: u.designation,
        passwordHash: await hashPassword(u.password),
        roleId,
        branchId,
        isActive: true,
        mfaSecret: (u as any).mfaSecret || null,
        mfaEnabled: Boolean((u as any).mfaSecret),
      },
    });
    created[u.roleName] = user.id;
    console.log(`     ✓ ${u.label}: ${u.email}`);
  }
  return created;
}

// ─── Seed Default Academic Session ───────────────────────────────────────────

async function seedAcademicSession(branchId: string) {
  console.log('  → Seeding default academic session...');
  const session = await prisma.academicSession.upsert({
    where: { branchId_name: { branchId, name: '2026-27' } },
    update: { isCurrent: true, isActive: true },
    create: {
      branchId,
      name: '2026-27',
      startDate: new Date('2026-04-01'),
      endDate: new Date('2027-03-31'),
      isCurrent: true,
      isActive: true,
    },
  });
  console.log(`     ✓ Academic Session: ${session.name} (current: ${session.isCurrent})`);
  return session;
}

// ─── Seed Sample Course + Batch ───────────────────────────────────────────────

async function seedCourseAndBatch(branchId: string, sessionId: string) {
  console.log('  → Seeding courses & batches...');

  const courseList = [
    { code: 'CLS-07', name: 'Class 7th', baseFee: 40000 },
    { code: 'CLS-08', name: 'Class 8th', baseFee: 45000 },
    { code: 'CLS-09', name: 'Class 9th', baseFee: 50000 },
    { code: 'CLS-10', name: 'Class 10th', baseFee: 55000 },
    { code: 'CLS-11', name: 'Class 11th', baseFee: 65000 },
    { code: 'CLS-12', name: 'Class 12th', baseFee: 75000 },
    { code: 'NEET', name: 'NEET Target', baseFee: 120000 },
    { code: 'JEE', name: 'JEE Target', baseFee: 130000 },
  ];

  const courses = [];
  for (const c of courseList) {
    const course = await prisma.course.upsert({
      where: { branchId_code: { branchId, code: c.code } },
      update: {},
      create: {
        branchId,
        code: c.code,
        name: c.name,
        credits: 120,
        semester: 1,
        description: `Curriculum for ${c.name}.`,
        baseFee: c.baseFee,
      },
    });
    courses.push(course);
    console.log(`     ✓ Course: ${course.code} — ${course.name}`);
  }

  const batch = await prisma.batch.upsert({
    where: { id: 'a0000000-0000-4000-a000-000000000001' },
    update: { sessionId },
    create: {
      id: 'a0000000-0000-4000-a000-000000000001',
      courseId: courses[0].id,
      sessionId,
      branchId,
      name: `${courses[0].code}-2025-A`,
      capacity: 60,
      startDate: new Date('2025-07-01'),
      endDate: new Date('2026-04-30'),
    },
  });

  console.log(`     ✓ Batch: ${batch.name}`);
  return { courses, batch };
}

// ─── Seed Sample Room ────────────────────────────────────────────────────────
async function seedRoom(branchId: string) {
  const room = await prisma.room.upsert({
    where: { id: 'b0000000-0000-4000-a000-000000001001' },
    update: {},
    create: {
      id: 'b0000000-0000-4000-a000-000000001001',
      name: 'Room 101',
      capacity: 40,
      branchId,
    },
  });
  console.log(`     ✓ Room: ${room.name}`);
  return room;
}

// ─── Seed Sample Student ──────────────────────────────────────────────────────

async function seedStudent(branchId: string, courseId: string, sessionId: string) {
  console.log('  → Seeding sample student profile...');

  const student = await prisma.student.upsert({
    where: { enrollmentNumber: 'NKC-2025-0001' },
    update: { courseId, sessionId },
    create: {
      enrollmentNumber: 'NKC-2025-0001',
      firstName: 'Aarav',
      lastName: 'Sharma',
      dob: new Date('2005-03-15'),
      gender: 'MALE',
      bloodGroup: 'B_POS',
      branchId,
      courseId,
      sessionId,
      status: 'ENROLLED',
      address: '45 Shivaji Nagar, Pune, MH 411005',
    },
  });

  await prisma.guardian.upsert({
    where: { id: 'c0000000-0000-4000-a000-000000000002' },
    update: {},
    create: {
      id: 'c0000000-0000-4000-a000-000000000002',
      studentId: student.id,
      name: 'Ramesh Sharma',
      relationship: 'Father',
      phone: '+91-9811234567',
      email: 'ramesh.sharma@email.com',
      occupation: 'Engineer',
      isPrimary: true,
    },
  });

  console.log(`     ✓ Student: ${student.firstName} ${student.lastName} (${student.enrollmentNumber})`);
  return student;
}

// ─── Seed Reference Bank Accounts ────────────────────────────────────────────
async function seedBankAccounts() {
  console.log('  → Seeding reference bank accounts...');
  const referenceAccounts = [
    {
      accountNumber: '327102000000025',
      accountLabel: 'Hostel & Mess Account (025)',
      bankName: 'Navodaya Reference Bank',
      defaultFeeCategory: 'HOSTEL_MESS' as const,
    },
    {
      accountNumber: '327102000000023',
      accountLabel: 'Tuition Fee Account (023)',
      bankName: 'Navodaya Reference Bank',
      defaultFeeCategory: 'TUITION' as const,
    },
    {
      accountNumber: '327102000000017',
      accountLabel: 'Amenities Account (017)',
      bankName: 'Navodaya Reference Bank',
      defaultFeeCategory: 'AMENITIES' as const,
    },
  ];

  for (const acc of referenceAccounts) {
    await (prisma as any).bankAccount.upsert({
      where: { accountNumber: acc.accountNumber },
      update: {
        accountLabel: acc.accountLabel,
        defaultFeeCategory: acc.defaultFeeCategory,
      },
      create: {
        branchId: null,
        accountNumber: acc.accountNumber,
        accountLabel: acc.accountLabel,
        bankName: acc.bankName,
        defaultFeeCategory: acc.defaultFeeCategory,
        currentBalance: BigInt(0),
        isActive: true,
      },
    });
    console.log(`     ✓ BankAccount: ${acc.accountLabel} (${acc.accountNumber} -> ${acc.defaultFeeCategory})`);
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log('\n🌱 Starting NKC IMS seed...\n');

  const roleIds = await seedRoles();
  const permIds = await seedPermissions();
  await seedRolePermissions(roleIds, permIds);
  const branch = await seedBranch();
  const session = await seedAcademicSession(branch.id);
  await seedUsers(branch.id, roleIds);
  await seedBankAccounts();
  const { courses } = await seedCourseAndBatch(branch.id, session.id);
  await seedRoom(branch.id);
  await seedStudent(branch.id, courses[0].id, session.id);

  console.log('\n✅ Seed complete.\n');
  console.log('  Default credentials:');
  console.log('  ┌─────────────────────────────────────────────────────────┐');
  console.log('  │  superadmin@nkc.edu.in   /  SuperAdmin@2026!            │');
  console.log('  │  branchadmin@nkc.edu.in  /  BranchAdmin@2026!           │');
  console.log('  │  faculty@nkc.edu.in      /  FacultyUser@2026!           │');
  console.log('  │  student@nkc.edu.in      /  StudentUser@2026!           │');
  console.log('  └─────────────────────────────────────────────────────────┘\n');
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
