import { z } from 'zod';
import { AdmissionKitSelectionInputSchema } from './operations.js';

export const STUDENT_CATEGORIES = [
  'GENERAL',
  'OBC',
  'SC',
  'ST',
  'EWS',
  'OTHER',
] as const;

export type StudentCategory = (typeof STUDENT_CATEGORIES)[number];

export const HOSTEL_ROOM_TYPES = ['AC', 'NON_AC'] as const;
export type HostelRoomType = (typeof HOSTEL_ROOM_TYPES)[number];

export const HOSTEL_ROOM_TYPE_LABELS: Record<HostelRoomType, string> = {
  AC: 'AC Room',
  NON_AC: 'Non-AC Room',
};

export const CreateStudentSchema = z.object({
  firstName: z.string().min(2, 'First name is too short').max(100),
  lastName: z.string().min(1, 'Last name is required').max(100),
  dob: z.coerce.date(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
  bloodGroup: z.enum(['A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG']).optional(),
  category: z.string().max(40).or(z.literal('')).optional(),
  nationality: z.string().max(80).or(z.literal('')).optional(),
  branchId: z.string().uuid(),
  photoUrl: z.string().url().optional(),
  address: z.string().optional(),
  city: z.string().max(100).or(z.literal('')).optional(),
  state: z.string().max(100).or(z.literal('')).optional(),
  pincode: z.string().max(12).or(z.literal('')).optional(),
  emergencyContactName: z.string().max(150).or(z.literal('')).optional(),
  emergencyContactPhone: z.string().min(10).max(20).or(z.literal('')).optional(),
  skills: z.array(z.string()).optional(),
  email: z.string().email().or(z.literal('')).optional(),
  phone: z.string().min(10).max(20).or(z.literal('')).optional(),
  aadharNumber: z.string().min(12).max(20).or(z.literal('')).optional(),
  admissionDate: z.coerce.date().optional(),
  previousSchool: z.string().max(255).or(z.literal('')).optional(),
  academicLevel: z.enum(['JUNIOR', 'SENIOR']).optional().nullable(),
  isHosteler: z.boolean().default(false),
  hostelRoomType: z.enum(HOSTEL_ROOM_TYPES).optional().nullable(),
  hasLaundry: z.boolean().optional(),
  discountPercent: z.coerce.number().min(0).max(100).default(0),
  paymentType: z.enum(['LUMP_SUM', 'INSTALLMENT']).default('LUMP_SUM'),
  feeStructureIds: z.array(z.string().uuid()).optional(),
  
  // Nested initial creations
  guardians: z.array(
    z.object({
      id: z.string().uuid().optional(),
      name: z.string().min(2).max(150),
      relationship: z.string().min(2).max(50),
      phone: z.string().min(10).max(20),
      email: z.string().email().or(z.literal('')).optional(),
      occupation: z.string().max(100).or(z.literal('')).optional(),
      isPrimary: z.boolean().default(false)
    })
  ).min(1, 'At least one guardian is required'),
  
  // Target batch & academic session
  batchId: z.string().uuid(),
  sessionId: z.string().uuid().optional(),
  
  // Link to Lead
  leadId: z.string().uuid().optional(),

  // Optional Admission Kit free first-time issuance selections
  admissionKitSelections: z.array(AdmissionKitSelectionInputSchema).optional(),
});

export type CreateStudentDto = z.infer<typeof CreateStudentSchema>;

export const UpdateStudentSchema = CreateStudentSchema.partial();
export type UpdateStudentDto = z.infer<typeof UpdateStudentSchema>;

export const StudentFilterQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  status: z.enum(['ENROLLED', 'SUSPENDED', 'ALUMNI', 'WITHDRAWN']).optional(),
  sessionId: z.string().uuid().optional(),
  batchId: z.string().uuid().optional(),
  search: z.string().optional(), // For name or enrollment number
  isHosteler: z.coerce.boolean().optional(),
  feeStatus: z.string().optional(), // OVERDUE, PENDING, PAID
  cursor: z.string().uuid().optional(), // For pagination
  take: z.coerce.number().min(1).max(100).default(20),
});

export type StudentFilterQueryDto = z.infer<typeof StudentFilterQuerySchema>;

export const TransferBatchSchema = z.object({
  targetBatchId: z.string().uuid('Invalid target batch ID'),
  remarks: z.string().max(500).optional(),
});
export type TransferBatchDto = z.infer<typeof TransferBatchSchema>;

export const UpdateStudentStatusSchema = z.object({
  status: z.enum(['ENROLLED', 'SUSPENDED', 'ALUMNI', 'WITHDRAWN']),
  remarks: z.string().max(500).optional(),
});
export type UpdateStudentStatusDto = z.infer<typeof UpdateStudentStatusSchema>;

export interface StudentIdentifiersPreview {
  enrollmentNumber: string;
  rollNumber: string;
  breakdown: {
    yy: string;
    mm: string;
    cc: string;
    yyyy: string;
    o: string;
    registrationSerial: number;
    rollSerial: number;
  };
}
