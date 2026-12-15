export const EMPLOYEE_CATEGORIES = [
  'TEACHER',
  'LAB_ASSISTANT',
  'OFFICE_STAFF',
  'COUNSELOR',
  'RECEPTIONIST',
  'ACCOUNTANT',
  'WARDEN',
  'LIBRARIAN',
  'GATE_GUARD',
  'COOK',
  'DRIVER',
  'HELPER',
  'MAID',
  'PEON',
  'CLEANER',
  'MAINTENANCE_STAFF',
  'OTHER',
] as const;

export type EmployeeCategory = (typeof EMPLOYEE_CATEGORIES)[number];

export const EMPLOYEE_CATEGORY_LABELS: Record<EmployeeCategory, string> = {
  TEACHER: 'Teacher / Faculty',
  LAB_ASSISTANT: 'Lab Assistant',
  OFFICE_STAFF: 'Office Staff',
  COUNSELOR: 'Counselor',
  RECEPTIONIST: 'Receptionist',
  ACCOUNTANT: 'Accountant',
  WARDEN: 'Hostel Warden',
  LIBRARIAN: 'Librarian',
  GATE_GUARD: 'Gate Security Guard',
  COOK: 'Mess Cook / Chef',
  DRIVER: 'Transport Driver',
  HELPER: 'Campus Helper',
  MAID: 'Hostel / Campus Maid',
  PEON: 'Office Peon / Attendant',
  CLEANER: 'Housekeeping / Cleaner',
  MAINTENANCE_STAFF: 'Maintenance Technician',
  OTHER: 'Other Staff',
};

export const TEACHING_EMPLOYEE_CATEGORIES: readonly EmployeeCategory[] = [
  'TEACHER',
  'LAB_ASSISTANT',
];

export type StaffGroup = 'TEACHING' | 'NON_TEACHING';

export function resolveStaffGroup(category: EmployeeCategory | string): StaffGroup {
  return TEACHING_EMPLOYEE_CATEGORIES.includes(category as EmployeeCategory)
    ? 'TEACHING'
    : 'NON_TEACHING';
}

export const EMPLOYMENT_TYPES = [
  'FULL_TIME',
  'PART_TIME',
  'CONTRACT',
  'DAILY_WAGE',
] as const;

export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  FULL_TIME: 'Full Time',
  PART_TIME: 'Part Time',
  CONTRACT: 'Contract',
  DAILY_WAGE: 'Daily Wage',
};

export const PAYMENT_FREQUENCIES = ['MONTHLY', 'WEEKLY', 'DAILY'] as const;

export type PaymentFrequency = (typeof PAYMENT_FREQUENCIES)[number];

export const PAYMENT_FREQUENCY_LABELS: Record<PaymentFrequency, string> = {
  MONTHLY: 'Monthly',
  WEEKLY: 'Weekly',
  DAILY: 'Daily',
};

export const EMPLOYEE_STATUSES = [
  'ACTIVE',
  'ON_LEAVE',
  'INACTIVE',
  'TERMINATED',
] as const;

export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number];

export const EMPLOYEE_STATUS_LABELS: Record<EmployeeStatus, string> = {
  ACTIVE: 'Active',
  ON_LEAVE: 'On Leave',
  INACTIVE: 'Inactive',
  TERMINATED: 'Terminated',
};

export const EMPLOYEE_DOCUMENT_TYPES = [
  'ID_PROOF',
  'RESUME',
  'JOINING_LETTER',
  'POLICE_VERIFICATION',
  'DRIVING_LICENSE',
  'EXPERIENCE_CERT',
  'OTHER',
] as const;

export type EmployeeDocumentType = (typeof EMPLOYEE_DOCUMENT_TYPES)[number];

export const EMPLOYEE_DOCUMENT_TYPE_LABELS: Record<EmployeeDocumentType, string> = {
  ID_PROOF: 'Government ID Proof',
  RESUME: 'Resume / CV',
  JOINING_LETTER: 'Appointment / Joining Letter',
  POLICE_VERIFICATION: 'Police Verification',
  DRIVING_LICENSE: 'Driving License',
  EXPERIENCE_CERT: 'Experience Certificate',
  OTHER: 'Other Document',
};

export const EXPENSE_CATEGORIES = [
  'ELECTRICAL',
  'PLUMBING',
  'HVAC_AC',
  'FURNITURE',
  'CLEANING_HOUSEKEEPING',
  'IT_EQUIPMENT',
  'INTERNET_UTILITIES',
  'RENT_LEASE',
  'SECURITY',
  'TRANSPORT_FUEL',
  'MESS_KITCHEN',
  'BUILDING_REPAIR',
  'STATIONERY_SUPPLIES',
  'ELECTRONICS',
  'MAINTENANCE',
  'STATIONERY',
  'UTILITIES',
  'OTHER',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  ELECTRICAL: 'Electrical',
  PLUMBING: 'Plumbing',
  HVAC_AC: 'AC & HVAC',
  FURNITURE: 'Furniture',
  CLEANING_HOUSEKEEPING: 'Cleaning & Housekeeping',
  IT_EQUIPMENT: 'IT & Networking',
  INTERNET_UTILITIES: 'Internet & Utilities',
  RENT_LEASE: 'Rent & Lease',
  SECURITY: 'Campus Security',
  TRANSPORT_FUEL: 'Transport & Fuel',
  MESS_KITCHEN: 'Mess & Kitchen',
  BUILDING_REPAIR: 'Building Repair',
  STATIONERY_SUPPLIES: 'Stationery & Supplies',
  ELECTRONICS: 'Electronics',
  MAINTENANCE: 'General Maintenance',
  STATIONERY: 'Stationery',
  UTILITIES: 'Utilities',
  OTHER: 'Other',
};

export const MAINTENANCE_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;

export type MaintenancePriority = (typeof MAINTENANCE_PRIORITIES)[number];

export const MAINTENANCE_WORK_STATUSES = [
  'REPORTED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
] as const;

export type MaintenanceWorkStatus = (typeof MAINTENANCE_WORK_STATUSES)[number];

export const EXPENSE_PAYMENT_STATUSES = ['UNPAID', 'PARTIAL', 'PAID'] as const;

export type ExpensePaymentStatus = (typeof EXPENSE_PAYMENT_STATUSES)[number];

export const EXPENSE_PAYMENT_MODES = [
  'CASH',
  'UPI',
  'BANK_TRANSFER',
  'CHEQUE',
  'CARD',
  'ONLINE',
  'OTHER',
] as const;

export type ExpensePaymentMode = (typeof EXPENSE_PAYMENT_MODES)[number];

export const EXPENSE_PAYMENT_MODE_LABELS: Record<ExpensePaymentMode, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  BANK_TRANSFER: 'Bank Transfer',
  CHEQUE: 'Cheque',
  CARD: 'Card',
  ONLINE: 'Online',
  OTHER: 'Other',
};

export const AUDIT_MODULES = [
  'AUTH',
  'BRANCHES',
  'STAFF',
  'STUDENTS',
  'ADMISSIONS',
  'ACADEMICS',
  'FEES',
  'BANK_ACCOUNTS',
  'CASH_LEDGER',
  'EXAMS',
  'INVENTORY',
  'EMPLOYEES',
  'HR',
  'MAINTENANCE',
  'SETTINGS',
  'OPERATIONS',
] as const;

export type AuditModule = (typeof AUDIT_MODULES)[number];

export const HOSTEL_STAY_STATUSES = [
  'ACTIVE_HOSTELER',
  'LEFT_TO_DAY_SCHOLAR',
  'COMPLETED',
] as const;

export type HostelStayStatus = (typeof HOSTEL_STAY_STATUSES)[number];

export const HOSTEL_STAY_STATUS_LABELS: Record<HostelStayStatus, string> = {
  ACTIVE_HOSTELER: 'Active Hosteler',
  LEFT_TO_DAY_SCHOLAR: 'Day Scholar (Left Hostel)',
  COMPLETED: 'Stay Completed',
};

export const STUDENT_RECORD_TYPES = ['FINE', 'COMPLAINT'] as const;
export type StudentFineComplaintType = (typeof STUDENT_RECORD_TYPES)[number];

export const STUDENT_RECORD_TYPE_LABELS: Record<StudentFineComplaintType, string> = {
  FINE: 'Fine / Penalty',
  COMPLAINT: 'Disciplinary Complaint',
};

export const STUDENT_RECORD_STATUSES = ['OPEN', 'PAID', 'WAIVED', 'RESOLVED'] as const;
export type StudentFineComplaintStatus = (typeof STUDENT_RECORD_STATUSES)[number];

export const STUDENT_RECORD_STATUS_LABELS: Record<StudentFineComplaintStatus, string> = {
  OPEN: 'Open',
  PAID: 'Paid',
  WAIVED: 'Waived',
  RESOLVED: 'Resolved',
};

export interface PreviousSessionDueBreakdownItem {
  sessionId: string | null;
  sessionName: string;
  pendingAmount: number;
  overdueCount: number;
}

export interface NoDuesEligibilitySummary {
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

export const WORKING_DAYS_OPTIONS = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
] as const;

export type WorkingDayOption = (typeof WORKING_DAYS_OPTIONS)[number];
