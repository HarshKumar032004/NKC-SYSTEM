'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  BRANCH_ACADEMIC_LEVELS,
  BRANCH_ACADEMIC_LEVEL_LABELS,
  CreateStudentSchema,
  HOSTEL_ROOM_TYPES,
  HOSTEL_ROOM_TYPE_LABELS,
  type AdmissionKitNode,
  type AdmissionKitSelectionInput,
  type BranchAcademicLevel,
  type HostelRoomType,
  type StudentIdentifiersPreview,
} from '@nkc/shared-types';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  FileText,
  FolderUp,
  GraduationCap,
  Loader2,
  Receipt,
  Trash2,
  Upload,
  User,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { previewFeePlanClient } from '@/lib/formatters/fee-calculator';
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
import { useBatches } from '@/lib/hooks/use-batches';
import { useBranches } from '@/lib/hooks/use-branches';
import { AdmissionKitSelector } from './components/admission-kit-selector';
import { UnifiedCollectFeeDialog } from '@/app/(dashboard)/fees/components/unified-collect-fee-dialog';
import { useAuthStore } from '@/store/auth-store';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumericInput } from '@/components/ui/numeric-input';
import { Skeleton } from '@/components/ui/skeleton';
import { MultiSelect } from '@/components/ui/multi-select';
import { PageHeader } from '@/components/ui/page-header';
import { startRouteProgress } from '@/components/ui/route-progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

const STEPS = [
  { id: 1, code: '01', name: 'Personal Details', subtitle: 'Identity & contact', icon: User },
  { id: 2, code: '02', name: 'Guardians', subtitle: 'Emergency & parent info', icon: Users },
  { id: 3, code: '03', name: 'Academic & Allocation', subtitle: 'Session, batch & address', icon: GraduationCap },
  { id: 4, code: '04', name: 'Finance & Hostel', subtitle: 'Fee structures & terms', icon: CreditCard },
  { id: 5, code: '05', name: 'Documents', subtitle: 'R2 vault attachments', icon: FolderUp },
] as const;

const PHONE_VALIDATION = z
  .string()
  .trim()
  .refine(
    (v) => /^[0-9+\-()\s]{10,20}$/.test(v) && v.replace(/\D/g, '').length >= 10,
    'Enter a valid 10+ digit phone number',
  );

const WizardStudentSchema = CreateStudentSchema.extend({
  firstName: z
    .string()
    .trim()
    .min(2, 'First name must be at least 2 non-whitespace characters')
    .max(100, 'First name cannot exceed 100 characters'),
  lastName: z
    .string()
    .trim()
    .min(1, 'Last name is required')
    .max(100, 'Last name cannot exceed 100 characters'),
  dob: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.coerce.date({ message: 'Valid date of birth is required' }),
  ),
  email: z
    .string()
    .trim()
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Please enter a valid email address')
    .optional(),
  phone: z
    .string()
    .trim()
    .refine(
      (v) => !v || (/^[0-9+\-()\s]{10,20}$/.test(v) && v.replace(/\D/g, '').length >= 10),
      'Phone must have at least 10 digits',
    )
    .optional(),
  aadharNumber: z
    .string()
    .trim()
    .refine((v) => !v || (v.length >= 12 && v.length <= 20), 'Aadhaar number must be 12-20 characters')
    .optional(),
  category: z.string().trim().max(40).optional(),
  nationality: z.string().trim().max(80).optional(),
  previousSchool: z.string().trim().max(255).optional(),
  address: z.string().trim().optional(),
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(100).optional(),
  pincode: z
    .string()
    .trim()
    .refine((v) => !v || /^[0-9A-Za-z\-\s]{4,12}$/.test(v), 'Pincode must be 4-12 valid characters')
    .optional(),
  emergencyContactName: z.string().trim().max(150).optional(),
  emergencyContactPhone: z
    .string()
    .trim()
    .refine(
      (v) => !v || (/^[0-9+\-()\s]{10,20}$/.test(v) && v.replace(/\D/g, '').length >= 10),
      'Emergency phone must have at least 10 digits',
    )
    .optional(),
  discountPercent: z.preprocess(
    (v) => {
      if (v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v))) {
        return 0;
      }
      return v;
    },
    z.coerce.number().min(0, 'Discount cannot be negative').max(100, 'Discount cannot exceed 100%'),
  ),
  installmentsCount: z.preprocess(
    (v) => {
      if (v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v))) {
        return undefined;
      }
      return v;
    },
    z.coerce.number().int().min(1, 'Minimum 1 installment').max(12, 'Maximum 12 installments').optional(),
  ),
  sessionId: z.string().uuid('Please select an academic session'),
  batchId: z.string().uuid('Please select a batch'),
  guardians: z
    .array(
      z.object({
        id: z.string().uuid().optional(),
        name: z
          .string()
          .trim()
          .min(2, 'Guardian name must be at least 2 characters')
          .max(150),
        relationship: z
          .string()
          .trim()
          .min(2, 'Relationship is required')
          .max(50),
        phone: PHONE_VALIDATION,
        email: z
          .string()
          .trim()
          .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid guardian email')
          .optional(),
        occupation: z.string().trim().max(100).optional(),
        isPrimary: z.boolean().default(false),
      }),
    )
    .min(1, 'At least one guardian is required'),
});

type WizardFormInput = z.input<typeof WizardStudentSchema>;
type WizardFormOutput = z.infer<typeof WizardStudentSchema>;

const STEP_FIELDS_MAP = new Map<number, Array<keyof WizardFormInput>>([
  [1, ['firstName', 'lastName', 'dob', 'gender', 'category', 'nationality', 'email', 'phone', 'aadharNumber']],
  [2, ['guardians', 'emergencyContactName', 'emergencyContactPhone']],
  [3, ['sessionId', 'batchId', 'academicLevel', 'admissionDate', 'previousSchool', 'address', 'city', 'state', 'pincode']],
  [4, ['isHosteler', 'hostelRoomType', 'hasLaundry', 'paymentType', 'feeStructureIds', 'discountPercent']],
  [5, []],
]);

const ACADEMIC_LEVEL_LABELS = new Map<BranchAcademicLevel, string>(
  Object.entries(BRANCH_ACADEMIC_LEVEL_LABELS) as [BranchAcademicLevel, string][],
);
const ROOM_TYPE_LABELS = new Map<HostelRoomType, string>(
  Object.entries(HOSTEL_ROOM_TYPE_LABELS) as [HostelRoomType, string][],
);
const CASTE_CATEGORY_PRESETS = new Set(['GENERAL', 'OBC', 'SC', 'ST', 'EWS']);

interface BatchItem {
  id: string;
  name: string;
  sessionId?: string | null;
}

interface FeeStructureItem {
  id: string;
  name: string;
  totalAmount: number;
  tuitionAmount?: number;
  hostelAmount?: number;
  hostelAcFee?: number;
  hostelNonAcFee?: number;
  messAmount?: number;
  laundryFee?: number;
  otherAmount?: number;
  admissionTuitionAmount?: number;
  admissionHostelAmount?: number;
  admissionMessAmount?: number;
  admissionOtherAmount?: number;
  defaultInstallments?: number;
  installmentIntervalDays?: number;
  sessionId?: string | null;
  batchId?: string | null;
  session?: { id: string; name: string } | null;
  batch?: { id: string; name: string } | null;
}

function resolveUploadMimeType(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  return 'application/octet-stream';
}

function NewStudentPageContent() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(1);
  const [maxValidatedStep, setMaxValidatedStep] = useState(1);
  const { user, activeBranchId } = useAuthStore();
  const effectiveBranchId = activeBranchId || user?.branchId || '';

  const { activeSessions, currentSession } = useAcademicSessions({ activeOnly: true });
  const { batches } = useBatches<BatchItem>();
  const { branches } = useBranches();
  const activeBranch = useMemo(
    () => branches.find((b) => b.id === effectiveBranchId) ?? null,
    [branches, effectiveBranchId],
  );
  const [customCategoryMode, setCustomCategoryMode] = useState(false);

  const { data: feeStructures = [] } = useQuery<FeeStructureItem[]>({
    queryKey: ['fees-structures', effectiveBranchId, 'ALL'],
    queryFn: async () => {
      const res = await apiClient.get<FeeStructureItem[]>('/fees/structures', {
        params: { branchId: effectiveBranchId },
      });
      return Array.isArray(res.data) ? res.data : [];
    },
    enabled: Boolean(effectiveBranchId),
    staleTime: 2 * 60 * 1000,
  });

  const { data: admissionKitTree = [] } = useQuery<AdmissionKitNode[]>({
    queryKey: ['admission-kits', effectiveBranchId],
    queryFn: async () => {
      const res = await apiClient.get<AdmissionKitNode[]>(
        '/operations/inventory/admission-kits',
      );
      return Array.isArray(res.data) ? res.data : [];
    },
    enabled: Boolean(effectiveBranchId),
    staleTime: 5 * 60 * 1000,
  });

  const [admissionKitSelections, setAdmissionKitSelections] = useState<AdmissionKitSelectionInput[]>([]);
  const [documents, setDocuments] = useState<{ file: File; name: string }[]>([]);
  const [currentDocType, setCurrentDocType] = useState('Aadhar Card');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [admittedStudent, setAdmittedStudent] = useState<{
    id: string;
    firstName: string;
    lastName: string;
    hasFeeStructures: boolean;
  } | null>(null);
  const [isPostAdmissionCollectOpen, setIsPostAdmissionCollectOpen] = useState(false);

  const searchParams = useSearchParams();
  const leadId = searchParams.get('leadId');
  const nameParam = searchParams.get('name') || '';
  const fatherNameParam = searchParams.get('fatherName') || '';
  const phoneParam = searchParams.get('phone') || '';
  const emailParam = searchParams.get('email') || '';
  const addressParam = searchParams.get('address') || '';
  const batchIdParam = searchParams.get('batchId') || '';
  const sessionIdParam = searchParams.get('sessionId') || '';

  const nameParts = nameParam.trim().split(/\s+/).filter(Boolean);
  const initialFirstName = nameParts[0] || '';
  const initialLastName = nameParts.slice(1).join(' ') || '';

  const form = useForm<WizardFormInput, unknown, WizardFormOutput>({
    resolver: zodResolver(WizardStudentSchema),
    mode: 'onBlur',
    defaultValues: {
      firstName: initialFirstName,
      lastName: initialLastName,
      gender: 'MALE',
      bloodGroup: 'O_POS',
      branchId: effectiveBranchId,
      sessionId: sessionIdParam || currentSession?.id || '',
      guardians: [
        {
          name: fatherNameParam,
          relationship: 'Father',
          phone: '',
          email: '',
          occupation: '',
          isPrimary: true,
        },
      ],
      batchId: batchIdParam,
      email: emailParam,
      phone: phoneParam,
      aadharNumber: '',
      category: 'GENERAL',
      nationality: 'Indian',
      academicLevel: 'SENIOR',
      admissionDate: new Date().toISOString().split('T')[0] as unknown as Date,
      previousSchool: '',
      address: addressParam,
      city: '',
      state: '',
      pincode: '',
      emergencyContactName: '',
      emergencyContactPhone: '',
      isHosteler: false,
      hostelRoomType: 'NON_AC',
      hasLaundry: false,
      discountPercent: 0,
      paymentType: 'LUMP_SUM',
      feeStructureIds: [],
      leadId: leadId || undefined,
    },
  });

  useEffect(() => {
    if (effectiveBranchId) {
      form.setValue('branchId', effectiveBranchId);
    }
  }, [effectiveBranchId, form]);

  useEffect(() => {
    if (activeBranch?.academicLevel) {
      form.setValue('academicLevel', activeBranch.academicLevel);
    }
  }, [activeBranch?.academicLevel, form]);

  // Pre-fill sessionId with currentSession when loaded (if not explicitly set via URL param)
  useEffect(() => {
    if (!form.getValues('sessionId') && currentSession?.id) {
      form.setValue('sessionId', currentSession.id, { shouldValidate: false });
    }
  }, [currentSession?.id, form]);

  const selectedSessionId = form.watch('sessionId');
  const selectedBatchId = form.watch('batchId');
  const watchedAdmissionDate = form.watch('admissionDate');
  const admissionDateIso = useMemo(() => {
    const raw = watchedAdmissionDate as unknown;
    if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
      return raw.toISOString().slice(0, 10);
    }
    if (typeof raw === 'string' && raw.trim()) {
      return raw.slice(0, 10);
    }
    return new Date().toISOString().slice(0, 10);
  }, [watchedAdmissionDate]);

  const { data: nextIdentifiers, isFetching: loadingIdentifiers } =
    useQuery<StudentIdentifiersPreview>({
      queryKey: [
        'student-next-identifiers',
        effectiveBranchId,
        selectedBatchId,
        selectedSessionId,
        admissionDateIso,
      ],
      queryFn: async () => {
        const res = await apiClient.get<StudentIdentifiersPreview>('/students/next-identifiers', {
          params: {
            ...(selectedBatchId ? { batchId: selectedBatchId } : {}),
            ...(selectedSessionId ? { sessionId: selectedSessionId } : {}),
            ...(admissionDateIso ? { admissionDate: admissionDateIso } : {}),
          },
        });
        return res.data;
      },
      enabled: Boolean(effectiveBranchId && selectedBatchId),
      staleTime: 10_000,
    });

  const filteredBatches = useMemo(() => {
    return batches.filter((b) => {
      if (selectedSessionId && b.sessionId && b.sessionId !== selectedSessionId) return false;
      return true;
    });
  }, [batches, selectedSessionId]);

  // Clear batchId whenever session changes away from current batch
  useEffect(() => {
    if (selectedBatchId && !filteredBatches.some((b) => b.id === selectedBatchId)) {
      form.setValue('batchId', '', { shouldValidate: step >= 3 });
    }
  }, [filteredBatches, selectedBatchId, form, step]);

  const relevantFeeStructures = useMemo(() => {
    const activeStructures = feeStructures.filter((f) => f.name !== 'Inventory & Materials');
    const sessionMatches = activeStructures.filter(
      (f) => !selectedSessionId || !f.sessionId || f.sessionId === selectedSessionId,
    );
    const batchMatches = sessionMatches.filter(
      (f) => !selectedBatchId || !f.batchId || f.batchId === selectedBatchId,
    );
    if (batchMatches.length > 0) return batchMatches;
    if (sessionMatches.length > 0) return sessionMatches;
    return activeStructures;
  }, [feeStructures, selectedSessionId, selectedBatchId]);

  const watchedFeeIds = form.watch('feeStructureIds');
  const watchedIsHosteler = form.watch('isHosteler');
  const watchedHostelRoomType = form.watch('hostelRoomType');
  const watchedHasLaundry = form.watch('hasLaundry');
  const watchedDiscountPercent = form.watch('discountPercent');
  const watchedPaymentType = form.watch('paymentType');
  const watchedInstallmentsCount = form.watch('installmentsCount');

  const feeSchedulePreview = useMemo(() => {
    const selectedIds = watchedFeeIds || [];
    const selected = feeStructures.filter((f) => selectedIds.includes(f.id));
    if (selected.length === 0) return null;

    let tuitionSum = 0;
    let hostelSum = 0;
    let hostelAcSum = 0;
    let hostelNonAcSum = 0;
    let messSum = 0;
    let laundrySum = 0;
    let otherSum = 0;
    let maxDefaultInstallments = 1;
    let intervalDays = 30;

    for (const s of selected) {
      const hasBreakdown =
        (s.tuitionAmount ?? 0) > 0 ||
        (s.hostelAmount ?? 0) > 0 ||
        (s.hostelAcFee ?? 0) > 0 ||
        (s.hostelNonAcFee ?? 0) > 0 ||
        (s.messAmount ?? 0) > 0 ||
        (s.laundryFee ?? 0) > 0 ||
        (s.otherAmount ?? 0) > 0;
      const baseTuition = hasBreakdown ? s.tuitionAmount ?? 0 : s.totalAmount;
      tuitionSum += baseTuition + (s.admissionTuitionAmount ?? 0);
      hostelSum += (s.hostelAmount ?? 0) + (s.admissionHostelAmount ?? 0);
      hostelAcSum += (s.hostelAcFee ?? 0) + (s.admissionHostelAmount ?? 0);
      hostelNonAcSum += (s.hostelNonAcFee ?? 0) + (s.admissionHostelAmount ?? 0);
      messSum += (s.messAmount ?? 0) + (s.admissionMessAmount ?? 0);
      laundrySum += s.laundryFee ?? 0;
      otherSum += (s.otherAmount ?? 0) + (s.admissionOtherAmount ?? 0);
      maxDefaultInstallments = Math.max(maxDefaultInstallments, s.defaultInstallments ?? 1);
      intervalDays = s.installmentIntervalDays ?? intervalDays;
    }

    const firstDue = new Date();
    firstDue.setDate(firstDue.getDate() + 15);
    const parsedDisc = Number(watchedDiscountPercent ?? 0);
    const resolvedCount =
      watchedPaymentType === 'INSTALLMENT'
        ? Number(watchedInstallmentsCount ?? Math.max(2, maxDefaultInstallments)) || 2
        : 1;

    return previewFeePlanClient({
      tuitionAmount: tuitionSum,
      hostelAmount: hostelSum,
      hostelAcFee: hostelAcSum,
      hostelNonAcFee: hostelNonAcSum,
      hostelRoomType: watchedIsHosteler
        ? (watchedHostelRoomType === 'AC' ? 'AC' : 'NON_AC')
        : null,
      messAmount: messSum,
      laundryFee: laundrySum,
      hasLaundry: watchedIsHosteler ? Boolean(watchedHasLaundry) : false,
      otherAmount: otherSum,
      isHosteler: Boolean(watchedIsHosteler),
      discountPercent: Number.isFinite(parsedDisc) ? parsedDisc : 0,
      installmentsCount: resolvedCount,
      firstDueDate: firstDue,
      intervalDays,
    });
  }, [
    feeStructures,
    watchedFeeIds,
    watchedIsHosteler,
    watchedHostelRoomType,
    watchedHasLaundry,
    watchedDiscountPercent,
    watchedPaymentType,
    watchedInstallmentsCount,
  ]);

  const { fields: guardianFields, append: appendGuardian, remove: removeGuardian } = useFieldArray({
    control: form.control,
    name: 'guardians',
  });

  const handleNextStep = async () => {
    const fieldsToValidate = STEP_FIELDS_MAP.get(step) ?? [];
    const isValid =
      fieldsToValidate.length === 0
        ? true
        : await form.trigger(fieldsToValidate, { shouldFocus: true });

    if (!isValid) {
      toast.error('Please fix the highlighted required fields before continuing.');
      return;
    }

    const next = Math.min(STEPS.length, step + 1);
    setMaxValidatedStep((prev) => Math.max(prev, next));
    setStep(next);
  };

  const handleStepperSelect = async (targetStep: number) => {
    if (targetStep === step) return;
    if (targetStep > maxValidatedStep) {
      toast.info('Please complete the current step before jumping ahead.');
      return;
    }
    if (targetStep > step) {
      const fieldsToValidate = STEP_FIELDS_MAP.get(step) ?? [];
      const isValid =
        fieldsToValidate.length === 0
          ? true
          : await form.trigger(fieldsToValidate, { shouldFocus: true });
      if (!isValid) {
        toast.error('Please fix the highlighted fields on this step first.');
        return;
      }
    }
    setStep(targetStep);
  };

  const onSubmit = async (data: WizardFormOutput) => {
    setIsUploading(true);
    let createdStudentId: string;

    try {
      const res = await apiClient.post<{ id: string }>('/students', {
        ...data,
        firstName: data.firstName.trim(),
        lastName: data.lastName.trim(),
        sessionId: data.sessionId,
        aadharNumber: data.aadharNumber?.trim() || undefined,
        category: data.category?.trim() || undefined,
        nationality: data.nationality?.trim() || undefined,
        email: data.email?.trim() || undefined,
        phone: data.phone?.trim() || undefined,
        previousSchool: data.previousSchool?.trim() || undefined,
        address: data.address?.trim() || undefined,
        city: data.city?.trim() || undefined,
        state: data.state?.trim() || undefined,
        pincode: data.pincode?.trim() || undefined,
        emergencyContactName: data.emergencyContactName?.trim() || undefined,
        emergencyContactPhone: data.emergencyContactPhone?.trim() || undefined,
        academicLevel: data.academicLevel ?? activeBranch?.academicLevel ?? 'SENIOR',
        isHosteler: Boolean(data.isHosteler),
        hostelRoomType: data.isHosteler ? (data.hostelRoomType || 'NON_AC') : null,
        hasLaundry: data.isHosteler ? Boolean(data.hasLaundry) : false,
        leadId: leadId || undefined,
        ...(admissionKitSelections.length > 0 ? { admissionKitSelections } : {}),
      });
      createdStudentId = res.data.id;
    } catch (error: unknown) {
      console.error('Failed to create student:', error);
      setIsUploading(false);
      toast.error(getApiErrorMessage(error, 'Failed to enroll student. Please review your entries.'));
      return;
    }

    // Student record is persisted; upload photo and documents concurrently via Promise.allSettled
    // so submission is fast and partial upload failures never leave the user stuck on /students/new.
    const uploadTasks: Promise<void>[] = [];

    if (photoFile) {
      const photoMime = resolveUploadMimeType(photoFile);
      uploadTasks.push(
        (async () => {
          const intentRes = await apiClient.post<{ uploadUrl: string; fileKey: string }>(
            `/students/${createdStudentId}/photo/upload-intent`,
            {
              mimeType: photoMime,
              sizeBytes: photoFile.size,
            },
          );

          const { uploadUrl, fileKey } = intentRes.data;
          const uploadRes = await fetch(uploadUrl, {
            method: 'PUT',
            body: photoFile,
            headers: { 'Content-Type': photoMime },
          });

          if (!uploadRes.ok) {
            throw new Error(`Failed to upload photo (${uploadRes.status})`);
          }

          await apiClient.patch(`/students/${createdStudentId}`, { photoUrl: fileKey });
        })(),
      );
    }

    for (const doc of documents) {
      const docMime = resolveUploadMimeType(doc.file);
      uploadTasks.push(
        (async () => {
          const intentRes = await apiClient.post<{ uploadUrl: string; fileKey: string }>(
            `/students/${createdStudentId}/documents/upload-intent`,
            {
              fileName: doc.file.name,
              mimeType: docMime,
              sizeBytes: doc.file.size,
            },
          );

          const { uploadUrl, fileKey } = intentRes.data;
          const uploadRes = await fetch(uploadUrl, {
            method: 'PUT',
            body: doc.file,
            headers: { 'Content-Type': docMime },
          });

          if (!uploadRes.ok) {
            throw new Error(`Failed to upload document ${doc.name} (${uploadRes.status})`);
          }

          await apiClient.post(`/students/${createdStudentId}/documents/confirm`, {
            fileKey,
            documentType: doc.name,
          });
        })(),
      );
    }

    let hasUploadFailures = false;
    if (uploadTasks.length > 0) {
      const results = await Promise.allSettled(uploadTasks);
      const failures = results.filter(
        (result): result is PromiseRejectedResult => result.status === 'rejected',
      );
      if (failures.length > 0) {
        hasUploadFailures = true;
        failures.forEach((failure) => console.error('Post-create upload failed:', failure.reason));
      }
    }

    queryClient.invalidateQueries({ queryKey: ['students'] });
    queryClient.invalidateQueries({ queryKey: ['admission-kits', effectiveBranchId] });
    queryClient.invalidateQueries({ queryKey: ['inventory', effectiveBranchId] });
    queryClient.invalidateQueries({ queryKey: ['inventory-kpis', effectiveBranchId] });
    setIsUploading(false);

    if (hasUploadFailures) {
      toast.warning(
        'Student created, but photo/document upload failed. You can upload files from the student profile.',
      );
    } else {
      toast.success('Student admitted and enrolled.');
    }

    setAdmittedStudent({
      id: createdStudentId,
      firstName: data.firstName.trim(),
      lastName: data.lastName.trim(),
      hasFeeStructures: (data.feeStructureIds?.length ?? 0) > 0 || Boolean(data.isHosteler),
    });
  };

  const onInvalid = (errors: Record<string, unknown>) => {
    const errorFields = Object.keys(errors).join(', ');
    toast.error(`Please fix required fields: ${errorFields}`);

    if (
      errors.firstName ||
      errors.lastName ||
      errors.dob ||
      errors.gender ||
      errors.bloodGroup ||
      errors.category ||
      errors.nationality ||
      errors.email ||
      errors.phone ||
      errors.aadharNumber
    ) {
      setStep(1);
    } else if (errors.guardians || errors.emergencyContactName || errors.emergencyContactPhone) {
      setStep(2);
    } else if (
      errors.sessionId ||
      errors.batchId ||
      errors.branchId ||
      errors.city ||
      errors.state ||
      errors.pincode
    ) {
      setStep(3);
    } else if (errors.isHosteler || errors.discountPercent || errors.paymentType || errors.feeStructureIds) {
      setStep(4);
    }
  };

  const currentStepMeta = STEPS.at(step - 1) ?? STEPS[0];
  const CurrentStepIcon = currentStepMeta.icon;
  const isSubmitting = form.formState.isSubmitting || isUploading;

  return (
    <div className="page-enter mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader
        title="Enroll Student"
        description={
          leadId
            ? 'Converting admissions lead into an active enrolled student.'
            : 'Complete all required stages to enroll a new student.'
        }
        breadcrumbs={
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href="/students">Students</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>Enroll Student</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/students">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Directory
          </Link>
        </Button>
      </PageHeader>

      {/* Editorial Stepper Rail (blocks jumping ahead past unvalidated steps) */}
      <nav aria-label="Enrollment steps" className="rounded-xl border border-border bg-card p-4 shadow-xs">
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {STEPS.map((s) => {
            const isComplete = step > s.id;
            const isCurrent = step === s.id;
            const isLocked = s.id > maxValidatedStep;
            const StepIcon = s.icon;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  disabled={isLocked || isSubmitting}
                  onClick={() => handleStepperSelect(s.id)}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-lg border p-2.5 text-left transition-[background-color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isCurrent
                      ? 'border-primary/40 bg-primary-subtle/70 text-foreground'
                      : isComplete
                        ? 'border-emerald-500/25 bg-emerald-500/5 text-foreground hover:bg-muted/60'
                        : isLocked
                          ? 'cursor-not-allowed border-border/50 bg-muted/20 text-muted-foreground opacity-60'
                          : 'border-border/70 bg-muted/30 text-muted-foreground hover:bg-muted/60',
                  )}
                >
                  <span
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-xs font-semibold',
                      isComplete
                        ? 'border-primary bg-primary text-primary-foreground'
                        : isCurrent
                          ? 'border-primary/40 bg-card text-primary'
                          : 'border-border bg-card text-muted-foreground',
                    )}
                  >
                    {isComplete ? (
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <StepIcon className="h-4 w-4" aria-hidden="true" />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="numeric block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Step {s.code}
                    </span>
                    <span className="block truncate text-xs font-semibold">{s.name}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Main Form Card */}
      <Card className="overflow-hidden rounded-2xl border-border/80 bg-card shadow-xs">
        <CardHeader className="border-b border-border/80 bg-muted/35">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary-subtle text-primary">
                <CurrentStepIcon className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <span className="numeric text-xs font-semibold text-primary">
                    {currentStepMeta.code}
                  </span>
                  <span>{currentStepMeta.name}</span>
                </CardTitle>
                <CardDescription>{currentStepMeta.subtitle}</CardDescription>
              </div>
            </div>
            <Badge variant="outline" className="numeric hidden sm:inline-flex">
              {step} / {STEPS.length}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="p-6">
          <form
            id="student-form"
            onSubmit={form.handleSubmit(onSubmit, onInvalid)}
            className="space-y-6"
          >
            {/* STEP 1: Personal Information */}
            {step === 1 && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="firstName">
                      First Name <span className="text-destructive">*</span>
                    </Label>
                    <Input id="firstName" placeholder="Rahul" {...form.register('firstName')} />
                    {form.formState.errors.firstName && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {form.formState.errors.firstName.message}
                      </p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="lastName">
                      Last Name <span className="text-destructive">*</span>
                    </Label>
                    <Input id="lastName" placeholder="Sharma" {...form.register('lastName')} />
                    {form.formState.errors.lastName && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {form.formState.errors.lastName.message}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="email">Email (optional)</Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder="student@example.com"
                      {...form.register('email')}
                    />
                    {form.formState.errors.email && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {form.formState.errors.email.message}
                      </p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="phone">Phone Number (optional)</Label>
                    <Input id="phone" placeholder="+91 9876543210" {...form.register('phone')} />
                    {form.formState.errors.phone && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {form.formState.errors.phone.message}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
                  <div className="space-y-2">
                    <Label htmlFor="dob">
                      Date of Birth <span className="text-destructive">*</span>
                    </Label>
                    <Input type="date" id="dob" {...form.register('dob')} />
                    {form.formState.errors.dob && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {form.formState.errors.dob.message}
                      </p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="aadharNumber">Aadhaar Number (optional)</Label>
                    <Input
                      id="aadharNumber"
                      placeholder="123456789012"
                      className="numeric"
                      {...form.register('aadharNumber')}
                    />
                    {form.formState.errors.aadharNumber && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {form.formState.errors.aadharNumber.message}
                      </p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="gender">
                      Gender <span className="text-destructive">*</span>
                    </Label>
                    <Controller
                      control={form.control}
                      name="gender"
                      render={({ field }) => (
                        <Select onValueChange={field.onChange} value={field.value}>
                          <SelectTrigger id="gender">
                            <SelectValue placeholder="Select gender" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="MALE">Male</SelectItem>
                            <SelectItem value="FEMALE">Female</SelectItem>
                            <SelectItem value="OTHER">Other</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    />
                    {form.formState.errors.gender && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {form.formState.errors.gender.message}
                      </p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="bloodGroup">Blood Group</Label>
                    <Controller
                      control={form.control}
                      name="bloodGroup"
                      render={({ field }) => (
                        <Select onValueChange={field.onChange} value={field.value || 'O_POS'}>
                          <SelectTrigger id="bloodGroup">
                            <SelectValue placeholder="Select blood group" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="A_POS">A+</SelectItem>
                            <SelectItem value="O_POS">O+</SelectItem>
                            <SelectItem value="B_POS">B+</SelectItem>
                            <SelectItem value="AB_POS">AB+</SelectItem>
                            <SelectItem value="A_NEG">A-</SelectItem>
                            <SelectItem value="O_NEG">O-</SelectItem>
                            <SelectItem value="B_NEG">B-</SelectItem>
                            <SelectItem value="AB_NEG">AB-</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="category">Category (optional)</Label>
                    <Controller
                      control={form.control}
                      name="category"
                      render={({ field }) => {
                        const rawVal = field.value || 'GENERAL';
                        const isPreset = CASTE_CATEGORY_PRESETS.has(rawVal);
                        const selectVal = isPreset && !customCategoryMode ? rawVal : 'OTHER';
                        return (
                          <div className="space-y-2">
                            <Select
                              value={selectVal}
                              onValueChange={(val) => {
                                if (val === 'OTHER') {
                                  setCustomCategoryMode(true);
                                  if (CASTE_CATEGORY_PRESETS.has(rawVal)) {
                                    field.onChange('');
                                  }
                                } else {
                                  setCustomCategoryMode(false);
                                  field.onChange(val);
                                }
                              }}
                            >
                              <SelectTrigger id="category">
                                <SelectValue placeholder="Select category" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="GENERAL">General</SelectItem>
                                <SelectItem value="OBC">OBC</SelectItem>
                                <SelectItem value="SC">SC</SelectItem>
                                <SelectItem value="ST">ST</SelectItem>
                                <SelectItem value="EWS">EWS</SelectItem>
                                <SelectItem value="OTHER">Other</SelectItem>
                              </SelectContent>
                            </Select>
                            {selectVal === 'OTHER' && (
                              <Input
                                value={rawVal === 'OTHER' ? '' : rawVal}
                                onChange={(e) => field.onChange(e.target.value)}
                                placeholder="Please specify category..."
                                aria-label="Custom student category"
                              />
                            )}
                          </div>
                        );
                      }}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="nationality">Nationality (optional)</Label>
                    <Input
                      id="nationality"
                      placeholder="Indian"
                      {...form.register('nationality')}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* STEP 2: Guardian & Contact Details */}
            {step === 2 && (
              <div className="space-y-5">
                {guardianFields.map((field, index) => {
                  const guardianError = Array.isArray(form.formState.errors.guardians)
                    ? form.formState.errors.guardians.at(index)
                    : undefined;
                  return (
                    <div
                      key={field.id}
                      className="group relative space-y-4 rounded-xl border border-border bg-muted/30 p-5 transition-colors hover:border-primary/40"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                          <span className="numeric flex h-6 w-6 items-center justify-center rounded-md border border-primary/25 bg-primary-subtle text-xs text-primary">
                            {index + 1}
                          </span>
                          {index === 0 ? 'Primary Guardian' : 'Additional Guardian'}
                        </h4>
                        {index > 0 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs text-destructive hover:bg-destructive-subtle hover:text-destructive"
                            onClick={() => removeGuardian(index)}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Remove
                          </Button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                        <div className="space-y-2">
                          <Label>
                            Full Name <span className="text-destructive">*</span>
                          </Label>
                          <Input
                            {...form.register(`guardians.${index}.name` as const)}
                            placeholder="Guardian Name"
                          />
                          {guardianError?.name && (
                            <p role="alert" className="text-xs font-medium text-destructive">
                              {guardianError.name.message}
                            </p>
                          )}
                        </div>
                        <div className="space-y-2">
                          <Label>
                            Relationship <span className="text-destructive">*</span>
                          </Label>
                          <Input
                            {...form.register(`guardians.${index}.relationship` as const)}
                            placeholder="e.g. Father, Mother"
                          />
                          {guardianError?.relationship && (
                            <p role="alert" className="text-xs font-medium text-destructive">
                              {guardianError.relationship.message}
                            </p>
                          )}
                        </div>
                        <div className="space-y-2">
                          <Label>
                            Phone Number <span className="text-destructive">*</span>
                          </Label>
                          <Input
                            {...form.register(`guardians.${index}.phone` as const)}
                            placeholder="+91 9876543210"
                          />
                          {guardianError?.phone && (
                            <p role="alert" className="text-xs font-medium text-destructive">
                              {guardianError.phone.message}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <Label>Email (optional)</Label>
                          <Input
                            type="email"
                            {...form.register(`guardians.${index}.email` as const)}
                            placeholder="Guardian Email"
                          />
                          {guardianError?.email && (
                            <p role="alert" className="text-xs font-medium text-destructive">
                              {guardianError.email.message}
                            </p>
                          )}
                        </div>
                        <div className="space-y-2">
                          <Label>Occupation (optional)</Label>
                          <Input
                            {...form.register(`guardians.${index}.occupation` as const)}
                            placeholder="e.g. Engineer, Business"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}

                <Button
                  type="button"
                  variant="outline"
                  className="w-full border-dashed hover:border-primary/40 hover:bg-primary-subtle/40 hover:text-primary"
                  onClick={() =>
                    appendGuardian({
                      name: '',
                      relationship: '',
                      phone: '',
                      email: '',
                      occupation: '',
                      isPrimary: false,
                    })
                  }
                >
                  + Add Another Guardian
                </Button>
              </div>
            )}

            {/* STEP 3: Academic & Batch Allocation */}
            {step === 3 && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="sessionId">
                      Academic Session <span className="text-destructive">*</span>
                    </Label>
                    <Controller
                      control={form.control}
                      name="sessionId"
                      render={({ field }) => (
                        <Select
                          value={field.value || ''}
                          onValueChange={(val) => field.onChange(val)}
                        >
                          <SelectTrigger id="sessionId">
                            <SelectValue placeholder="Select academic session" />
                          </SelectTrigger>
                          <SelectContent>
                            {activeSessions.map((s) => (
                              <SelectItem key={s.id} value={s.id}>
                                {s.name} {s.isCurrent ? '(Current)' : ''}
                              </SelectItem>
                            ))}
                            {activeSessions.length === 0 && (
                              <SelectItem value="none" disabled>
                                No active academic sessions found
                              </SelectItem>
                            )}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    {form.formState.errors.sessionId && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {form.formState.errors.sessionId.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="batchId">
                      Batch Allocation <span className="text-destructive">*</span>
                    </Label>
                    <Controller
                      control={form.control}
                      name="batchId"
                      render={({ field }) => (
                        <Select onValueChange={field.onChange} value={field.value || ''}>
                          <SelectTrigger id="batchId">
                            <SelectValue placeholder="Select an academic batch" />
                          </SelectTrigger>
                          <SelectContent>
                            {filteredBatches.map((batch) => (
                              <SelectItem key={batch.id} value={batch.id}>
                                {batch.name}
                              </SelectItem>
                            ))}
                            {filteredBatches.length === 0 && (
                              <SelectItem value="none" disabled>
                                No batches match selected session
                              </SelectItem>
                            )}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    {selectedSessionId && filteredBatches.length === 0 ? (
                      <p className="rounded-md border border-amber-500/30 bg-highlight-subtle/60 px-2.5 py-1.5 text-xs text-highlight">
                        No batch exists yet for this Academic Session.{' '}
                        <Link href="/batches" className="font-semibold underline">
                          Create a matching batch
                        </Link>
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Batches are filtered by the chosen Academic Session.
                      </p>
                    )}
                    {form.formState.errors.batchId && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {form.formState.errors.batchId.message}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                  <div className="space-y-2">
                    <Label htmlFor="academicLevel">Campus Wing (Junior / Senior)</Label>
                    <Controller
                      control={form.control}
                      name="academicLevel"
                      render={({ field }) => (
                        <Select
                          onValueChange={(val) => field.onChange(val as BranchAcademicLevel)}
                          value={field.value || activeBranch?.academicLevel || 'SENIOR'}
                        >
                          <SelectTrigger id="academicLevel">
                            <SelectValue placeholder="Select Junior / Senior" />
                          </SelectTrigger>
                          <SelectContent>
                            {BRANCH_ACADEMIC_LEVELS.map((lvl) => (
                              <SelectItem key={lvl} value={lvl}>
                                {ACADEMIC_LEVEL_LABELS.get(lvl) ?? lvl}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="admissionDate">Admission Date</Label>
                    <Input
                      type="date"
                      id="admissionDate"
                      {...form.register('admissionDate', { valueAsDate: true })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="previousSchool">Previous School (optional)</Label>
                    <Input
                      id="previousSchool"
                      placeholder="St. Xavier's High School"
                      {...form.register('previousSchool')}
                    />
                  </div>
                </div>

                {selectedBatchId && (
                  <div className="rounded-xl border border-primary/25 bg-primary-subtle/30 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                          Auto-Generated Student Identifiers (#15)
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Assigned atomically at enrollment from Admission Date, Session &amp; Batch stream.
                        </p>
                      </div>
                      {loadingIdentifiers ? (
                        <Badge variant="outline" className="gap-1.5 text-xs">
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          Calculating...
                        </Badge>
                      ) : nextIdentifiers ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary" className="numeric px-2.5 py-1 text-xs font-semibold">
                            Reg No: {nextIdentifiers.enrollmentNumber}
                          </Badge>
                          <Badge variant="info" className="numeric px-2.5 py-1 text-xs font-semibold">
                            Roll No: {nextIdentifiers.rollNumber}
                          </Badge>
                        </div>
                      ) : null}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="address">Street / Locality Address (optional)</Label>
                  <Input
                    id="address"
                    placeholder="123 Main Street, Civil Lines"
                    {...form.register('address')}
                  />
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                  <div className="space-y-2">
                    <Label htmlFor="city">City (optional)</Label>
                    <Input
                      id="city"
                      placeholder="Jaipur"
                      {...form.register('city')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="state">State (optional)</Label>
                    <Input
                      id="state"
                      placeholder="Rajasthan"
                      {...form.register('state')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="pincode">Pincode (optional)</Label>
                    <Input
                      id="pincode"
                      placeholder="302001"
                      className="numeric"
                      {...form.register('pincode')}
                    />
                    {form.formState.errors.pincode && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {form.formState.errors.pincode.message}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 rounded-xl border border-border/80 bg-muted/25 p-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="emergencyContactName">Emergency Contact Name (optional)</Label>
                    <Input
                      id="emergencyContactName"
                      placeholder="Alternate family contact"
                      {...form.register('emergencyContactName')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="emergencyContactPhone">Emergency Contact Phone (optional)</Label>
                    <Input
                      id="emergencyContactPhone"
                      type="tel"
                      placeholder="+91 9876501234"
                      {...form.register('emergencyContactPhone')}
                    />
                    {form.formState.errors.emergencyContactPhone && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {form.formState.errors.emergencyContactPhone.message}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-border bg-muted/35 p-6 text-center">
                  <Avatar className="h-14 w-14 rounded-xl border border-primary/20">
                    {photoFile && (
                      <AvatarImage
                        src={URL.createObjectURL(photoFile)}
                        alt="Student preview"
                        className="object-cover"
                      />
                    )}
                    <AvatarFallback className="rounded-xl bg-primary-subtle">
                      <User className="h-6 w-6 text-primary" aria-hidden="true" />
                    </AvatarFallback>
                  </Avatar>
                  <h4 className="text-sm font-semibold text-foreground">Upload Student Photo (optional)</h4>
                  <p className="max-w-sm text-xs text-muted-foreground">
                    Passport-sized photograph (Max 10MB, JPG/PNG). Uploaded directly to encrypted vault.
                  </p>
                  <Input
                    type="file"
                    id="photo"
                    accept="image/jpeg,image/png,image/webp"
                    className="max-w-[260px] cursor-pointer"
                    onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
                  />
                </div>
              </div>
            )}

            {/* STEP 4: Finance & Hostel */}
            {step === 4 && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <Controller
                    control={form.control}
                    name="isHosteler"
                    render={({ field }) => (
                      <div className="flex flex-row items-start gap-3 rounded-xl border border-border bg-muted/30 p-4">
                        <Checkbox
                          id="isHosteler"
                          checked={Boolean(field.value)}
                          onChange={(e) => field.onChange(e.target.checked)}
                          className="mt-0.5"
                        />
                        <div className="space-y-1 leading-none">
                          <Label htmlFor="isHosteler" className="cursor-pointer">
                            Opt-in for Hostel &amp; Mess
                          </Label>
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            Hostel and mess fee installments will be generated automatically for this student.
                          </p>
                        </div>
                      </div>
                    )}
                  />

                  <div className="space-y-2">
                    <Label htmlFor="paymentType">
                      Payment Type <span className="text-destructive">*</span>
                    </Label>
                    <Controller
                      control={form.control}
                      name="paymentType"
                      render={({ field }) => (
                        <Select onValueChange={field.onChange} value={field.value}>
                          <SelectTrigger id="paymentType">
                            <SelectValue placeholder="Select payment type" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="LUMP_SUM">Lump Sum (Full Payment)</SelectItem>
                            <SelectItem value="INSTALLMENT">Installments</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                </div>

                {watchedIsHosteler && (
                  <div className="grid grid-cols-1 gap-4 rounded-xl border border-primary/25 bg-primary-subtle/25 p-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="hostelRoomType">
                        Hostel Room Type <span className="text-destructive">*</span>
                      </Label>
                      <Controller
                        control={form.control}
                        name="hostelRoomType"
                        render={({ field }) => (
                          <Select
                            onValueChange={(val) => field.onChange(val as HostelRoomType)}
                            value={field.value || 'NON_AC'}
                          >
                            <SelectTrigger id="hostelRoomType">
                              <SelectValue placeholder="Select AC / Non-AC" />
                            </SelectTrigger>
                            <SelectContent>
                              {HOSTEL_ROOM_TYPES.map((rt) => (
                                <SelectItem key={rt} value={rt}>
                                  {ROOM_TYPE_LABELS.get(rt) ?? rt}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      />
                    </div>

                    <Controller
                      control={form.control}
                      name="hasLaundry"
                      render={({ field }) => (
                        <div className="flex flex-row items-start gap-3 rounded-xl border border-border bg-card p-3.5">
                          <Checkbox
                            id="hasLaundry"
                            checked={Boolean(field.value)}
                            onChange={(e) => field.onChange(e.target.checked)}
                            className="mt-0.5"
                          />
                          <div className="space-y-1 leading-none">
                            <Label htmlFor="hasLaundry" className="cursor-pointer">
                              Include Laundry Service (Amenities)
                            </Label>
                            <p className="text-xs leading-relaxed text-muted-foreground">
                              Adds configured hostel laundry charge (credited to Amenities ...017).
                            </p>
                          </div>
                        </div>
                      )}
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="feeStructureIds">Applicable Fee Structures (optional)</Label>
                  <Controller
                    control={form.control}
                    name="feeStructureIds"
                    render={({ field }) => (
                      <MultiSelect
                        id="feeStructureIds"
                        options={relevantFeeStructures.map((f) => ({
                          label: `${f.name}${f.session?.name ? ` · ${f.session.name}` : ''} (${formatCurrencyFromPaise(f.totalAmount)})`,
                          value: f.id,
                        }))}
                        onChange={field.onChange}
                        selected={field.value || []}
                        placeholder="Select fee structures..."
                      />
                    )}
                  />
                  {form.formState.errors.feeStructureIds && (
                    <p role="alert" className="text-xs font-medium text-destructive">
                      {form.formState.errors.feeStructureIds.message as string}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="discountPercent">Tuition Fee Rebate (%)</Label>
                    <Controller
                      control={form.control}
                      name="discountPercent"
                      render={({ field }) => (
                        <NumericInput
                          id="discountPercent"
                          allowDecimal
                          maxDecimals={2}
                          placeholder="e.g. 10"
                          name={field.name}
                          ref={field.ref}
                          onBlur={field.onBlur}
                          value={
                            field.value === undefined || field.value === null
                              ? ''
                              : (field.value as string | number)
                          }
                          onValueChange={(value) => field.onChange(value)}
                        />
                      )}
                    />
                    {form.formState.errors.discountPercent && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {form.formState.errors.discountPercent.message as string}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      Scholarship rebate applies strictly to Tuition Fee ONLY (Hostel, Mess &amp; Other remain untouched).
                    </p>
                  </div>

                  {watchedPaymentType === 'INSTALLMENT' && (
                    <div className="space-y-2">
                      <Label htmlFor="installmentsCount">Number of Installments (1–12)</Label>
                      <Controller
                        control={form.control}
                        name="installmentsCount"
                        render={({ field }) => (
                          <NumericInput
                            id="installmentsCount"
                            placeholder="e.g. 4"
                            name={field.name}
                            ref={field.ref}
                            onBlur={field.onBlur}
                            value={
                              field.value === undefined || field.value === null
                                ? ''
                                : (field.value as string | number)
                            }
                            onValueChange={(value) => field.onChange(value)}
                          />
                        )}
                      />
                      {form.formState.errors.installmentsCount && (
                        <p role="alert" className="text-xs font-medium text-destructive">
                          {form.formState.errors.installmentsCount.message as string}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        Overrides the structure default tranche count when splitting payments.
                      </p>
                    </div>
                  )}
                </div>

                {feeSchedulePreview && (
                  <div className="space-y-3 rounded-xl border border-border bg-muted/35 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5 text-xs">
                      <span className="font-semibold uppercase tracking-wider text-muted-foreground">
                        Admission Fee Preview ({watchedIsHosteler ? 'Hosteler' : 'Day Scholar'})
                      </span>
                      <div className="flex flex-wrap items-center gap-3">
                        <span>
                          Gross:{' '}
                          <strong className="numeric text-foreground">
                            {formatCurrencyFromPaise(feeSchedulePreview.grossTotal)}
                          </strong>
                        </span>
                        {feeSchedulePreview.discountAmount > 0 && (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            Tuition Rebate ({feeSchedulePreview.discountPercent}% off Tuition):{' '}
                            <strong className="numeric">
                              -{formatCurrencyFromPaise(feeSchedulePreview.discountAmount)}
                            </strong>
                          </span>
                        )}
                        <span>
                          Net Total:{' '}
                          <strong className="numeric text-primary">
                            {formatCurrencyFromPaise(feeSchedulePreview.netTotal)}
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                      <div className="rounded-lg border border-border bg-card px-2.5 py-2">
                        <div className="text-[11px] text-muted-foreground">Tuition</div>
                        <div className="numeric font-semibold text-foreground">
                          {formatCurrencyFromPaise(feeSchedulePreview.tuitionTotal)}
                        </div>
                      </div>
                      <div className="rounded-lg border border-border bg-card px-2.5 py-2">
                        <div className="text-[11px] text-muted-foreground">Hostel</div>
                        <div className="numeric font-semibold text-foreground">
                          {formatCurrencyFromPaise(feeSchedulePreview.hostelTotal)}
                        </div>
                      </div>
                      <div className="rounded-lg border border-border bg-card px-2.5 py-2">
                        <div className="text-[11px] text-muted-foreground">Mess</div>
                        <div className="numeric font-semibold text-foreground">
                          {formatCurrencyFromPaise(feeSchedulePreview.messTotal)}
                        </div>
                      </div>
                      <div className="rounded-lg border border-border bg-card px-2.5 py-2">
                        <div className="text-[11px] text-muted-foreground">Other</div>
                        <div className="numeric font-semibold text-foreground">
                          {formatCurrencyFromPaise(feeSchedulePreview.otherTotal)}
                        </div>
                      </div>
                    </div>

                    {feeSchedulePreview.installments.length > 0 && (
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {feeSchedulePreview.installments.map((inst) => (
                          <div
                            key={inst.installmentNumber}
                            className="flex items-center justify-between rounded-lg border border-border/70 bg-card px-3 py-1.5 text-xs"
                          >
                            <span className="font-medium text-foreground">
                              Inst. {inst.installmentNumber}/{inst.totalInstallments}
                            </span>
                            <span className="numeric text-muted-foreground">
                              {inst.dueDate.toLocaleDateString('en-IN', {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                                timeZone: 'UTC',
                              })}
                            </span>
                            <span className="numeric font-semibold text-foreground">
                              {formatCurrencyFromPaise(inst.amountDue)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <AdmissionKitSelector
                  kitTree={admissionKitTree}
                  selections={admissionKitSelections}
                  onChange={setAdmissionKitSelections}
                />
              </div>
            )}

            {/* STEP 5: Documents */}
            {step === 5 && (
              <div className="space-y-5">
                <div className="flex flex-col gap-4 rounded-xl border border-border bg-muted/30 p-5">
                  <div>
                    <h4 className="text-sm font-semibold text-foreground">
                      Stage Academic Documents (optional)
                    </h4>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Attach Aadhaar, marksheets, or certificates for encrypted R2 upload on submit.
                    </p>
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                    <div className="flex-1 space-y-2">
                      <Label htmlFor="documentType">Document Type</Label>
                      <Select value={currentDocType} onValueChange={setCurrentDocType}>
                        <SelectTrigger id="documentType">
                          <SelectValue placeholder="Select type" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Aadhar Card">Aadhar Card</SelectItem>
                          <SelectItem value="10th Marksheet">10th Marksheet</SelectItem>
                          <SelectItem value="12th Marksheet">12th Marksheet</SelectItem>
                          <SelectItem value="Transfer Certificate">Transfer Certificate (TC)</SelectItem>
                          <SelectItem value="Migration Certificate">Migration Certificate</SelectItem>
                          <SelectItem value="Character Certificate">Character Certificate</SelectItem>
                          <SelectItem value="Other">Other</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex-1 space-y-2">
                      <Label htmlFor="doc-file-input">Select File</Label>
                      <Input
                        type="file"
                        id="doc-file-input"
                        className="cursor-pointer"
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        const fileInput = document.getElementById(
                          'doc-file-input',
                        ) as HTMLInputElement | null;
                        const file = fileInput?.files?.[0];
                        if (file) {
                          setDocuments((prev) => [...prev, { file, name: currentDocType }]);
                          fileInput.value = '';
                        }
                      }}
                    >
                      <Upload className="h-4 w-4 text-primary" aria-hidden="true" />
                      Add
                    </Button>
                  </div>

                  {documents.length > 0 && (
                    <div className="space-y-2 pt-2">
                      <Label className="text-xs uppercase tracking-wider text-muted-foreground">
                        Staged Documents ({documents.length})
                      </Label>
                      <div className="space-y-2">
                        {documents.map((doc, idx) => (
                          <div
                            key={`${doc.name}-${idx}`}
                            className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary-subtle text-primary">
                                <FileText className="h-4 w-4" aria-hidden="true" />
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-foreground">
                                  {doc.name}
                                </p>
                                <p className="numeric truncate text-xs text-muted-foreground">
                                  {doc.file.name} ({(doc.file.size / 1024).toFixed(1)} KB)
                                </p>
                              </div>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Remove ${doc.name}`}
                              className="text-destructive hover:bg-destructive-subtle hover:text-destructive"
                              onClick={() =>
                                setDocuments((prev) => prev.filter((_, i) => i !== idx))
                              }
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </form>
        </CardContent>

        <CardFooter className="flex items-center justify-between border-t border-border/80 bg-muted/35 p-6">
          <Button
            type="button"
            variant="outline"
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            disabled={step === 1 || isSubmitting}
          >
            Back
          </Button>

          {step < STEPS.length ? (
            <Button
              key="continue-btn"
              type="button"
              onClick={handleNextStep}
              className="gap-1.5"
            >
              Continue
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : (
            <Button
              key="complete-admission-btn"
              id="complete-admission-btn"
              type="submit"
              form="student-form"
              variant="success"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Completing Admission…
                </>
              ) : (
                'Complete Admission'
              )}
            </Button>
          )}
        </CardFooter>
      </Card>

      <Dialog
        open={Boolean(admittedStudent) && !isPostAdmissionCollectOpen}
        onOpenChange={(open) => {
          if (!open && admittedStudent) {
            startRouteProgress();
            router.push(`/students/${admittedStudent.id}`);
          }
        }}
      >
        <DialogContent className="w-[95vw] sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              Student Admitted &amp; Enrolled
            </DialogTitle>
            <DialogDescription>
              {admittedStudent
                ? `${admittedStudent.firstName} ${admittedStudent.lastName} has been enrolled cleanly.${admittedStudent.hasFeeStructures ? ' You can collect their Admission Fee / first payment immediately or proceed to their profile.' : ''}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (!admittedStudent) return;
                startRouteProgress();
                router.push(`/students/${admittedStudent.id}`);
              }}
            >
              Go to Student Profile
            </Button>
            {admittedStudent?.hasFeeStructures && (
              <Button
                type="button"
                onClick={() => setIsPostAdmissionCollectOpen(true)}
              >
                <Receipt className="h-4 w-4" aria-hidden="true" />
                Collect Admission Fee Now
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <UnifiedCollectFeeDialog
        isOpen={isPostAdmissionCollectOpen}
        onClose={() => {
          setIsPostAdmissionCollectOpen(false);
          if (admittedStudent) {
            startRouteProgress();
            router.push(`/students/${admittedStudent.id}`);
          }
        }}
        student={admittedStudent}
      />
    </div>
  );
}

export default function NewStudentPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6" aria-busy="true" aria-label="Loading admission form">
          <div className="space-y-2 border-b border-border/80 pb-5">
            <Skeleton className="h-7 w-56" />
            <Skeleton className="h-4 w-80 max-w-full" />
          </div>
          <Skeleton className="h-[460px] w-full rounded-xl" />
        </div>
      }
    >
      <NewStudentPageContent />
    </Suspense>
  );
}
