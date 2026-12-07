export const ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  BRANCH_ADMIN: 'BRANCH_ADMIN',
  FACULTY: 'FACULTY',
  TEACHER: 'TEACHER',
  COUNSELOR: 'COUNSELOR',
  ACCOUNTANT: 'ACCOUNTANT',
  RECEPTIONIST: 'RECEPTIONIST',
  STAFF: 'STAFF',
  STUDENT: 'STUDENT',
} as const;

export type RoleName = (typeof ROLES)[keyof typeof ROLES];

export const PORTAL_STAFF_ROLES: readonly string[] = [
  ROLES.SUPER_ADMIN,
  ROLES.BRANCH_ADMIN,
  ROLES.FACULTY,
  ROLES.TEACHER,
  ROLES.COUNSELOR,
  ROLES.ACCOUNTANT,
  ROLES.RECEPTIONIST,
  ROLES.STAFF,
];

const ALL_STAFF = new Set<string>(PORTAL_STAFF_ROLES);
const ADMIN_ROLES = new Set<string>([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN]);
const SUPER_ADMIN_ONLY = new Set<string>([ROLES.SUPER_ADMIN]);

interface RouteRule {
  pattern: string;
  exact?: boolean;
  allowedRoles: ReadonlySet<string>;
}

// Ordered from most-specific prefix to general prefix
const ROUTE_RULES: readonly RouteRule[] = [
  { pattern: '/', exact: true, allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT, ROLES.STAFF]) },
  { pattern: '/reports', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT, ROLES.STAFF]) },
  { pattern: '/branches', allowedRoles: SUPER_ADMIN_ONLY },
  { pattern: '/staff', allowedRoles: ADMIN_ROLES },
  { pattern: '/employees/new', allowedRoles: ADMIN_ROLES },
  { pattern: '/employees', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT]) },
  { pattern: '/hr/payroll', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT]) },
  { pattern: '/hr', allowedRoles: ADMIN_ROLES },
  { pattern: '/maintenance', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT]) },
  { pattern: '/settings/notifications', allowedRoles: ADMIN_ROLES },
  { pattern: '/settings', allowedRoles: ALL_STAFF },
  { pattern: '/admissions', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.COUNSELOR, ROLES.RECEPTIONIST, ROLES.STAFF]) },
  { pattern: '/students/new', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.COUNSELOR, ROLES.RECEPTIONIST]) },
  { pattern: '/students', allowedRoles: ALL_STAFF },
  { pattern: '/attendance', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.FACULTY, ROLES.TEACHER]) },
  { pattern: '/exams', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.FACULTY, ROLES.TEACHER]) },
  { pattern: '/batches', allowedRoles: ALL_STAFF },
  { pattern: '/sessions', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.COUNSELOR, ROLES.RECEPTIONIST, ROLES.ACCOUNTANT, ROLES.STAFF]) },
  { pattern: '/fees', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT, ROLES.RECEPTIONIST, ROLES.COUNSELOR, ROLES.STAFF]) },
  { pattern: '/timetable', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.FACULTY, ROLES.TEACHER, ROLES.RECEPTIONIST, ROLES.STAFF]) },
  { pattern: '/rooms', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.RECEPTIONIST, ROLES.STAFF]) },
  { pattern: '/operations/inventory', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT, ROLES.STAFF]) },
  { pattern: '/operations/id-cards', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.COUNSELOR, ROLES.RECEPTIONIST, ROLES.STAFF]) },
  { pattern: '/operations', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT, ROLES.STAFF]) },
];

export function isStudentRole(role?: string | null): boolean {
  return role === ROLES.STUDENT;
}

export function isPortalRole(role?: string | null): boolean {
  return Boolean(role && ALL_STAFF.has(role));
}

export function getDefaultRouteForRole(role?: string | null): string {
  switch (role) {
    case ROLES.FACULTY:
    case ROLES.TEACHER:
      return '/attendance';
    case ROLES.COUNSELOR:
    case ROLES.RECEPTIONIST:
      return '/admissions';
    case ROLES.ACCOUNTANT:
    case ROLES.STAFF:
    case ROLES.BRANCH_ADMIN:
    case ROLES.SUPER_ADMIN:
      return '/';
    default:
      return '/login';
  }
}

export function canAccessRoute(role: string | undefined | null, pathname: string): boolean {
  if (!role || !isPortalRole(role)) {
    return false;
  }

  const normalized = pathname.split('?')[0].replace(/\/+$/, '') || '/';

  // Employee edit route (/employees/:id/edit) requires admin privileges
  if (/^\/employees\/[^/]+\/edit$/.test(normalized)) {
    return role === ROLES.SUPER_ADMIN || role === ROLES.BRANCH_ADMIN;
  }

  // Student edit route (/students/:id/edit) requires update permission (not read-only teacher/accountant)
  if (/^\/students\/[^/]+\/edit$/.test(normalized)) {
    return (
      role === ROLES.SUPER_ADMIN ||
      role === ROLES.BRANCH_ADMIN ||
      role === ROLES.COUNSELOR ||
      role === ROLES.RECEPTIONIST ||
      role === ROLES.STAFF
    );
  }

  for (const rule of ROUTE_RULES) {
    if (rule.exact) {
      if (normalized === rule.pattern) {
        return rule.allowedRoles.has(role);
      }
      continue;
    }

    if (normalized === rule.pattern || normalized.startsWith(`${rule.pattern}/`)) {
      return rule.allowedRoles.has(role);
    }
  }

  // Fail-closed for any unknown protected route unless SUPER_ADMIN
  return role === ROLES.SUPER_ADMIN;
}

const ROLE_DISPLAY_NAMES = new Map<string, string>([
  ['SUPER_ADMIN', 'Super Admin'],
  ['BRANCH_ADMIN', 'Branch Admin'],
  ['FACULTY', 'Faculty'],
  ['TEACHER', 'Teacher'],
  ['COUNSELOR', 'Counselor'],
  ['ACCOUNTANT', 'Accountant'],
  ['RECEPTIONIST', 'Receptionist'],
  ['STAFF', 'Staff'],
  ['STUDENT', 'Student'],
]);

export function getRoleDisplayName(role?: string | null): string {
  if (!role) return 'Guest';
  return ROLE_DISPLAY_NAMES.get(role) ?? role.toLowerCase().replaceAll('_', ' ');
}
