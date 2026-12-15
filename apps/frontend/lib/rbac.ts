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

export type SidebarNavGroupLabel =
  | 'Overview'
  | 'Academics'
  | 'Finance'
  | 'Operations'
  | 'Human Resources'
  | 'System';

export type SidebarIconKey =
  | 'dashboard'
  | 'reports'
  | 'admissions'
  | 'students'
  | 'attendance'
  | 'exams'
  | 'batches'
  | 'sessions'
  | 'fees'
  | 'cash-ledger'
  | 'bank-accounts'
  | 'payroll'
  | 'timetable'
  | 'rooms'
  | 'inventory'
  | 'id-cards'
  | 'branches'
  | 'staff'
  | 'employees'
  | 'hr'
  | 'maintenance'
  | 'whatsapp'
  | 'settings';

export interface SidebarModuleSpec {
  id: string;
  name: string;
  group: SidebarNavGroupLabel;
  href: string;
  iconKey: SidebarIconKey;
  parentId?: string;
  onlyWhenCannotAccess?: string;
}

/**
 * Single canonical source of truth for Sidebar sections and navigation ordering.
 * Used identically by DashboardLayout, CommandPalette, and /staff Role Access Preview.
 */
export const SIDEBAR_MODULE_SPECS: readonly SidebarModuleSpec[] = [
  // Overview
  { id: 'dashboard', name: 'Dashboard', group: 'Overview', href: '/', iconKey: 'dashboard' },
  { id: 'reports', name: 'Reports', group: 'Overview', href: '/reports', iconKey: 'reports' },

  // Academics
  { id: 'admissions', name: 'Admissions', group: 'Academics', href: '/admissions', iconKey: 'admissions' },
  { id: 'students', name: 'Students', group: 'Academics', href: '/students', iconKey: 'students' },
  { id: 'attendance', name: 'Attendance', group: 'Academics', href: '/attendance', iconKey: 'attendance' },
  { id: 'exams', name: 'Exams', group: 'Academics', href: '/exams', iconKey: 'exams' },
  { id: 'batches', name: 'Batches', group: 'Academics', href: '/batches', iconKey: 'batches' },
  { id: 'sessions', name: 'Academic Sessions', group: 'Academics', href: '/sessions', iconKey: 'sessions' },

  // Finance
  { id: 'fees', name: 'Fees & Payments', group: 'Finance', href: '/fees', iconKey: 'fees' },
  { id: 'cash-ledger', name: 'Cash Ledger', group: 'Finance', href: '/cash-ledger', iconKey: 'cash-ledger' },
  { id: 'bank-accounts', name: 'Bank Accounts', group: 'Finance', href: '/bank-accounts', iconKey: 'bank-accounts' },
  {
    id: 'payroll-runs',
    name: 'Payroll Runs',
    group: 'Finance',
    href: '/hr/payroll',
    iconKey: 'payroll',
    onlyWhenCannotAccess: '/hr',
  },

  // Operations
  { id: 'timetable', name: 'Timetable', group: 'Operations', href: '/timetable', iconKey: 'timetable' },
  { id: 'rooms', name: 'Rooms', group: 'Operations', href: '/rooms', iconKey: 'rooms' },
  { id: 'inventory', name: 'Inventory', group: 'Operations', href: '/operations/inventory', iconKey: 'inventory' },
  {
    id: 'id-cards',
    name: 'ID Cards',
    group: 'Operations',
    href: '/operations/id-cards',
    iconKey: 'id-cards',
    parentId: 'inventory',
  },
  { id: 'whatsapp', name: 'WhatsApp Alerts', group: 'Operations', href: '/whatsapp', iconKey: 'whatsapp' },
  { id: 'branches', name: 'Branches', group: 'Operations', href: '/branches', iconKey: 'branches' },

  // Human Resources
  { id: 'staff', name: 'Staff & Access', group: 'Human Resources', href: '/staff', iconKey: 'staff' },
  { id: 'employees', name: 'Employees', group: 'Human Resources', href: '/employees', iconKey: 'employees' },
  { id: 'hr', name: 'HR & Payroll', group: 'Human Resources', href: '/hr', iconKey: 'hr' },
  { id: 'maintenance', name: 'Maintenance', group: 'Human Resources', href: '/maintenance', iconKey: 'maintenance' },

  // System
  { id: 'settings', name: 'Settings', group: 'System', href: '/settings', iconKey: 'settings' },
];

export const SIDEBAR_GROUP_ORDER: readonly SidebarNavGroupLabel[] = [
  'Overview',
  'Academics',
  'Finance',
  'Operations',
  'Human Resources',
  'System',
];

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
  { pattern: '/staff', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT]) },
  { pattern: '/employees/new', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT]) },
  { pattern: '/employees', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT]) },
  { pattern: '/hr/payroll', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT]) },
  { pattern: '/hr', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT]) },
  { pattern: '/cash-ledger', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT, ROLES.STAFF]) },
  { pattern: '/bank-accounts', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT]) },
  { pattern: '/maintenance', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.ACCOUNTANT]) },
  { pattern: '/settings/notifications', allowedRoles: ADMIN_ROLES },
  { pattern: '/settings', allowedRoles: ALL_STAFF },
  { pattern: '/admissions', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.COUNSELOR, ROLES.RECEPTIONIST, ROLES.ACCOUNTANT, ROLES.STAFF]) },
  { pattern: '/admission', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.COUNSELOR, ROLES.RECEPTIONIST, ROLES.ACCOUNTANT, ROLES.STAFF]) },
  { pattern: '/students/new', allowedRoles: new Set([ROLES.SUPER_ADMIN, ROLES.BRANCH_ADMIN, ROLES.COUNSELOR, ROLES.RECEPTIONIST, ROLES.ACCOUNTANT]) },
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
  { pattern: '/whatsapp', allowedRoles: ALL_STAFF },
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

  // SUPER_ADMIN unconditionally bypasses all route restrictions across the portal
  if (role === ROLES.SUPER_ADMIN) {
    return true;
  }

  const normalized = pathname.split('?')[0].replace(/\/+$/, '') || '/';

  // Employee edit route (/employees/:id/edit) requires admin or accountant privileges
  if (/^\/employees\/[^/]+\/edit$/.test(normalized)) {
    return role === ROLES.BRANCH_ADMIN || role === ROLES.ACCOUNTANT;
  }

  // Student edit route (/students/:id/edit) requires update permission
  if (/^\/students\/[^/]+\/edit$/.test(normalized)) {
    return (
      role === ROLES.BRANCH_ADMIN ||
      role === ROLES.COUNSELOR ||
      role === ROLES.RECEPTIONIST ||
      role === ROLES.ACCOUNTANT ||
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

  // Fail-closed for any unknown protected route for non-SUPER_ADMIN roles
  return false;
}

export interface SidebarTreeItem extends SidebarModuleSpec {
  children: SidebarModuleSpec[];
}

export interface SidebarTreeGroup {
  label: SidebarNavGroupLabel;
  items: SidebarTreeItem[];
}

/**
 * Computes the hierarchical Sidebar navigation groups visible for a given role.
 */
export function getVisibleSidebarGroups(role: string | undefined | null): SidebarTreeGroup[] {
  const byParent = new Map<string, SidebarModuleSpec[]>();
  const topLevel: SidebarModuleSpec[] = [];

  for (const spec of SIDEBAR_MODULE_SPECS) {
    if (spec.parentId) {
      const existing = byParent.get(spec.parentId) ?? [];
      existing.push(spec);
      byParent.set(spec.parentId, existing);
    } else {
      topLevel.push(spec);
    }
  }

  const groupItems = new Map<SidebarNavGroupLabel, SidebarTreeItem[]>(
    SIDEBAR_GROUP_ORDER.map((label) => [label, []]),
  );

  for (const spec of topLevel) {
    if (spec.onlyWhenCannotAccess && canAccessRoute(role, spec.onlyWhenCannotAccess)) {
      continue;
    }
    const rawChildren = byParent.get(spec.id) ?? [];
    const visibleChildren = rawChildren.filter((child) => canAccessRoute(role, child.href));
    const canAccessSelf = canAccessRoute(role, spec.href);

    const bucket = groupItems.get(spec.group);
    if (!bucket) continue;

    if (canAccessSelf) {
      bucket.push({ ...spec, children: visibleChildren });
    } else if (visibleChildren.length > 0) {
      for (const child of visibleChildren) {
        bucket.push({ ...child, children: [] });
      }
    }
  }

  return SIDEBAR_GROUP_ORDER.map((label) => ({
    label,
    items: groupItems.get(label) ?? [],
  })).filter((g) => g.items.length > 0);
}

export interface RoleSidebarAccessSummary {
  role: string;
  displayName: string;
  isGlobalAdmin: boolean;
  branchScopeNote: string;
  allowedSections: Array<{ id: string; name: string; group: SidebarNavGroupLabel }>;
  restrictedSections: Array<{ id: string; name: string; group: SidebarNavGroupLabel }>;
}

/**
 * Computes human-readable Sidebar display names (with zero URL path strings)
 * accessible and hidden for a given portal role, derived directly from the canonical Sidebar RBAC matrix.
 */
export function getRoleSidebarAccess(role: string): RoleSidebarAccessSummary {
  const displayName = getRoleDisplayName(role);
  const isGlobalAdmin = role === ROLES.SUPER_ADMIN;

  const visibleGroups = getVisibleSidebarGroups(role);
  const allowedIds = new Set<string>();
  const allowedSections: Array<{ id: string; name: string; group: SidebarNavGroupLabel }> = [];

  for (const group of visibleGroups) {
    for (const item of group.items) {
      if (!allowedIds.has(item.id)) {
        allowedIds.add(item.id);
        allowedSections.push({ id: item.id, name: item.name, group: group.label });
      }
      for (const child of item.children) {
        if (!allowedIds.has(child.id)) {
          allowedIds.add(child.id);
          allowedSections.push({ id: child.id, name: child.name, group: group.label });
        }
      }
    }
  }

  const restrictedSections: Array<{ id: string; name: string; group: SidebarNavGroupLabel }> = [];
  for (const spec of SIDEBAR_MODULE_SPECS) {
    // Skip conditional fallback alias ('Payroll Runs' when HR & Payroll already covers payroll)
    if (spec.onlyWhenCannotAccess && canAccessRoute(role, spec.onlyWhenCannotAccess)) {
      continue;
    }
    if (!allowedIds.has(spec.id)) {
      restrictedSections.push({ id: spec.id, name: spec.name, group: spec.group });
    }
  }

  return {
    role,
    displayName,
    isGlobalAdmin,
    branchScopeNote: isGlobalAdmin
      ? 'Full multi-branch access — can view, create, and switch across all institute branches.'
      : 'Restricted to the selected branch only — cannot view or switch to other branches.',
    allowedSections,
    restrictedSections,
  };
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
