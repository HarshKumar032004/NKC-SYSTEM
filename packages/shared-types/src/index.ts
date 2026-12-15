export const UserRole = {
  ADMIN: 'ADMIN',
  FACULTY: 'FACULTY',
  STUDENT: 'STUDENT',
} as const;

export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export interface ApiSuccessResponse<T> {
  statusCode: number;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorResponse {
  statusCode: number;
  error: string;
  message: string | string[];
  fieldErrors?: Record<string, string>;
  timestamp?: string;
  path?: string;
  requestId?: string;
}

export const STAFF_ROLE_NAMES = [
  'SUPER_ADMIN',
  'BRANCH_ADMIN',
  'FACULTY',
  'TEACHER',
  'COUNSELOR',
  'ACCOUNTANT',
  'RECEPTIONIST',
  'STAFF',
] as const;

export type StaffRoleName = (typeof STAFF_ROLE_NAMES)[number];

export type HealthStatus = 'ok' | 'error';

export interface HealthCheckResponse {
  status: HealthStatus;
  timestamp: string;
  service: string;
  version: string;
  uptimeSeconds: number;
}

export interface DependencyCheckResult {
  status: 'up' | 'down';
  latencyMs?: number;
  error?: string;
}

export interface ReadinessCheckResponse {
  status: HealthStatus;
  timestamp: string;
  service: string;
  checks: {
    database: DependencyCheckResult;
    redis: DependencyCheckResult;
  };
}

export * from './student.js';
export * from './branch.js';
export * from './operations.js';
export * from './sprint4.js';
export * from './finance.js';
export * from './cash-ledger.js';
export * from './exams.js';
export * from './whatsapp.js';
export * from './password.js';
