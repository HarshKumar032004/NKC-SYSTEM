'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { getApiErrorMessage } from '@/lib/api-error';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  BRANCH_ACADEMIC_LEVELS,
  BRANCH_ACADEMIC_LEVEL_LABELS,
  CreateStudentSchema,
  HOSTEL_ROOM_TYPES,
  HOSTEL_ROOM_TYPE_LABELS,
  type BranchAcademicLevel,
  type HostelRoomType,
} from '@nkc/shared-types';
import {
  ArrowLeft,
  CreditCard,
  GraduationCap,
  Loader2,
  Trash2,
  User,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { formatDecimal } from '@/lib/formatters/decimal';
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumericInput } from '@/components/ui/numeric-input';
import { PageHeader } from '@/components/ui/page-header';
import { startRouteProgress } from '@/components/ui/route-progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

interface LoadedGuardian {
  id: string;
  name: string;
  relationship: string;
  phone: string;
  email?: string | null;
  occupation?: string | null;
  isPrimary?: boolean;
}

function EditStudentSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6" role="status" aria-live="polite" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-72" />
      </div>
      {Array.from({ length: 3 }).map((_, idx) => (
        <Card key={idx} className="overflow-hidden rounded-2xl">
          <CardHeader className="border-b border-border/80 bg-muted/35">
            <Skeleton className="h-5 w-44" />
            <Skeleton className="mt-1.5 h-3.5 w-64" />
          </CardHeader>
          <CardContent className="grid gap-4 p-6 sm:grid-cols-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

const emptyToUndefined = (v: unknown) => {
  if (v === null || v === undefined) return undefined;
  if (typeof v === 'string' && v.trim() === '') return undefined;
  if (v instanceof Date && Number.isNaN(v.getTime())) return undefined;
  return v;
};

const EditStudentFormSchema = CreateStudentSchema.omit({
  batchId: true,
  branchId: true,
  feeStructureIds: true,
  leadId: true,
  photoUrl: true,
  skills: true,
}).extend({
  firstName: z
    .string()
    .trim()
    .min(2, 'First name must be at least 2 non-whitespace characters')
    .max(100),
  lastName: z.string().trim().min(1, 'Last name is required').max(100),
  dob: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.coerce.date({ message: 'Valid date of birth is required' }),
  ),
  bloodGroup: z
    .enum(['A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG'])
    .or(z.literal(''))
    .optional(),
  admissionDate: z.preprocess(emptyToUndefined, z.coerce.date().optional()),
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
    .refine((v) => !v || (v.length >= 12 && v.length <= 20), 'Aadhaar must be 12-20 characters')
    .optional(),
  category: z.string().trim().max(40).optional(),
  nationality: z.string().trim().max(80).optional(),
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
  previousSchool: z.string().trim().max(255).optional(),
  discountPercent: z.preprocess(
    (v) => {
      if (v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v))) {
        return 0;
      }
      return v;
    },
    z.coerce.number().min(0, 'Discount cannot be negative').max(100, 'Discount cannot exceed 100%'),
  ),
  sessionId: z.string().uuid('Please select an academic session'),
  guardians: z
    .array(
      z.object({
        id: z.string().uuid().or(z.literal('')).optional(),
        name: z.string().trim().min(2, 'Guardian name is required').max(150),
        relationship: z.string().trim().min(2, 'Relationship is required').max(50),
        phone: z
          .string()
          .trim()
          .refine(
            (v) => /^[0-9+\-()\s]{10,20}$/.test(v) && v.replace(/\D/g, '').length >= 10,
            'Enter a valid 10+ digit guardian phone',
          ),
        email: z
          .string()
          .trim()
          .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Invalid guardian email')
          .optional(),
        occupation: z.string().trim().max(100).optional(),
        isPrimary: z.boolean().default(false),
      }),
    )
    .min(1, 'At least one guardian is required'),
});

function trimToUndefined(value?: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function resolvePhotoMimeType(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

const EDIT_LEVEL_LABELS = new Map<BranchAcademicLevel, string>(
  Object.entries(BRANCH_ACADEMIC_LEVEL_LABELS) as [BranchAcademicLevel, string][],
);
const EDIT_ROOM_TYPE_LABELS = new Map<HostelRoomType, string>(
  Object.entries(HOSTEL_ROOM_TYPE_LABELS) as [HostelRoomType, string][],
);
const EDIT_CATEGORY_PRESETS = new Set(['GENERAL', 'OBC', 'SC', 'ST', 'EWS']);

type EditStudentInput = z.input<typeof EditStudentFormSchema>;
type EditStudentOutput = z.infer<typeof EditStudentFormSchema>;

export default function EditStudentPage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;
  const queryClient = useQueryClient();

  const { allSessions } = useAcademicSessions();

  const [isLoading, setIsLoading] = useState(true);
  const [studentDisplayName, setStudentDisplayName] = useState('Student');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [currentPhotoUrl, setCurrentPhotoUrl] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [customCategoryMode, setCustomCategoryMode] = useState(false);

  const form = useForm<EditStudentInput, unknown, EditStudentOutput>({
    resolver: zodResolver(EditStudentFormSchema),
    mode: 'onBlur',
  });
  const watchedEditIsHosteler = form.watch('isHosteler');

  const { fields: guardianFields, append: appendGuardian, remove: removeGuardian } = useFieldArray({
    control: form.control,
    name: 'guardians',
  });

  useEffect(() => {
    apiClient
      .get(`/students/${id}`)
      .then((res) => {
        const student = res.data;
        const fullName = `${student.firstName || ''} ${student.lastName || ''}`.trim();
        if (fullName) setStudentDisplayName(fullName);

        const parsedDiscount = Number.parseFloat(formatDecimal(student.discountPercent));
        form.reset({
          firstName: student.firstName || '',
          lastName: student.lastName || '',
          email: student.email || '',
          phone: student.phone || '',
          dob: student.dob ? (new Date(student.dob).toISOString().split('T')[0] as unknown as Date) : undefined,
          gender: student.gender || 'MALE',
          bloodGroup: student.bloodGroup || undefined,
          category: student.category || '',
          nationality: student.nationality || '',
          academicLevel: student.academicLevel || 'SENIOR',
          address: student.address || '',
          city: student.city || '',
          state: student.state || '',
          pincode: student.pincode || '',
          emergencyContactName: student.emergencyContactName || '',
          emergencyContactPhone: student.emergencyContactPhone || '',
          aadharNumber: student.aadharNumber || '',
          admissionDate: student.admissionDate
            ? (new Date(student.admissionDate).toISOString().split('T')[0] as unknown as Date)
            : undefined,
          previousSchool: student.previousSchool || '',
          sessionId: student.sessionId || student.session?.id || '',
          isHosteler: Boolean(student.isHosteler),
          hostelRoomType: student.hostelRoomType === 'AC' ? 'AC' : 'NON_AC',
          hasLaundry: Boolean(student.hasLaundry),
          discountPercent: Number.isFinite(parsedDiscount) ? parsedDiscount : 0,
          paymentType: student.paymentType || 'LUMP_SUM',
          guardians:
            student.guardians?.map((g: LoadedGuardian) => ({
              ...(g.id ? { id: g.id } : {}),
              name: g.name || '',
              relationship: g.relationship || '',
              phone: g.phone || '',
              email: g.email || '',
              occupation: g.occupation || '',
              isPrimary: Boolean(g.isPrimary),
            })) || [],
        });
        setCurrentPhotoUrl(student.photoUrl || '');
        setIsLoading(false);
      })
      .catch((err) => {
        console.error(err);
        toast.error(getApiErrorMessage(err, 'Failed to load student details.'));
        setIsLoading(false);
      });
  }, [id, form]);

  const onSubmit = async (data: EditStudentOutput) => {
    try {
      setIsUploading(true);
      let uploadedPhotoKey: string | undefined;

      if (photoFile) {
        const photoMime = resolvePhotoMimeType(photoFile);
        const intentRes = await apiClient.post<{ uploadUrl: string; fileKey: string }>(
          `/students/${id}/photo/upload-intent`,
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

        uploadedPhotoKey = fileKey;
      }

      const payload: Record<string, unknown> = {
        firstName: data.firstName.trim(),
        lastName: data.lastName.trim(),
        dob: data.dob.toISOString(),
        gender: data.gender,
        bloodGroup: data.bloodGroup || undefined,
        category: trimToUndefined(data.category),
        nationality: trimToUndefined(data.nationality),
        academicLevel: data.academicLevel ?? 'SENIOR',
        sessionId: data.sessionId,
        email: trimToUndefined(data.email),
        phone: trimToUndefined(data.phone),
        aadharNumber: trimToUndefined(data.aadharNumber),
        address: trimToUndefined(data.address),
        city: trimToUndefined(data.city),
        state: trimToUndefined(data.state),
        pincode: trimToUndefined(data.pincode),
        emergencyContactName: trimToUndefined(data.emergencyContactName),
        emergencyContactPhone: trimToUndefined(data.emergencyContactPhone),
        previousSchool: trimToUndefined(data.previousSchool),
        admissionDate:
          data.admissionDate instanceof Date && !Number.isNaN(data.admissionDate.getTime())
            ? data.admissionDate.toISOString()
            : undefined,
        isHosteler: Boolean(data.isHosteler),
        hostelRoomType: data.isHosteler ? (data.hostelRoomType || 'NON_AC') : null,
        hasLaundry: data.isHosteler ? Boolean(data.hasLaundry) : false,
        discountPercent: Number.isFinite(data.discountPercent) ? data.discountPercent : 0,
        paymentType: data.paymentType,
        guardians: data.guardians.map((g) => ({
          ...(g.id ? { id: g.id } : {}),
          name: g.name.trim(),
          relationship: g.relationship.trim(),
          phone: g.phone.trim(),
          email: trimToUndefined(g.email),
          occupation: trimToUndefined(g.occupation),
          isPrimary: Boolean(g.isPrimary),
        })),
      };

      if (uploadedPhotoKey) {
        payload.photoUrl = uploadedPhotoKey;
      }

      await apiClient.patch(`/students/${id}`, payload);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['student', id] }),
        queryClient.invalidateQueries({ queryKey: ['students'] }),
      ]);
      toast.success('Student details updated.');
      startRouteProgress();
      router.push(`/students/${id}`);
    } catch (error: unknown) {
      console.error('Failed to update student:', error);
      setIsUploading(false);
      toast.error(getApiErrorMessage(error, 'Failed to update student. Please check inputs.'));
    }
  };

  const onInvalid = (errors: Record<string, unknown>) => {
    const errorFields = Object.keys(errors);
    toast.error(
      errorFields.length > 0
        ? `Please fix required fields: ${errorFields.join(', ')}`
        : 'Please fix all highlighted required fields before saving.',
    );
  };

  if (isLoading) return <EditStudentSkeleton />;

  const isSaving = form.formState.isSubmitting || isUploading;

  return (
    <div className="page-enter mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader
        title={`Edit ${studentDisplayName}`}
        description="Update personal records, boarding preferences, and guardian contacts."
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
                <BreadcrumbLink asChild>
                  <Link href={`/students/${id}`}>{studentDisplayName}</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>Edit</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
      >
        <Button variant="outline" size="sm" asChild>
          <Link href={`/students/${id}`}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Profile
          </Link>
        </Button>
      </PageHeader>

      <form
        id="edit-student-form"
        onSubmit={form.handleSubmit(onSubmit, onInvalid)}
        className="space-y-6"
      >
        {/* ── SECTION 01: PERSONAL IDENTITY ── */}
        <Card className="overflow-hidden rounded-2xl border-border/80">
          <CardHeader className="border-b border-border/80 bg-muted/35">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary-subtle text-primary">
                <User className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <span className="numeric text-xs font-semibold text-primary">01</span>
                  <span>Personal Information</span>
                </CardTitle>
                <CardDescription>Primary student identity and contact fields.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-5 p-6">
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="firstName">
                  First Name <span className="text-destructive">*</span>
                </Label>
                <Input id="firstName" {...form.register('firstName')} />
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
                <Input id="lastName" {...form.register('lastName')} />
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
                <Input id="email" type="email" {...form.register('email')} />
                {form.formState.errors.email && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {form.formState.errors.email.message}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="phone">Phone Number (optional)</Label>
                <Input id="phone" {...form.register('phone')} />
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
                    <Select onValueChange={field.onChange} value={field.value || ''}>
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
              </div>
              <div className="space-y-2">
                <Label htmlFor="bloodGroup">Blood Group</Label>
                <Controller
                  control={form.control}
                  name="bloodGroup"
                  render={({ field }) => (
                    <Select onValueChange={field.onChange} value={field.value || ''}>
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
                    const rawVal = field.value || '';
                    const isKnownPreset = rawVal === '' || EDIT_CATEGORY_PRESETS.has(rawVal);
                    const selectVal =
                      customCategoryMode || (!isKnownPreset && rawVal !== '')
                        ? 'OTHER'
                        : rawVal;
                    return (
                      <div className="space-y-2">
                        <Select
                          value={selectVal}
                          onValueChange={(val) => {
                            if (val === 'OTHER') {
                              setCustomCategoryMode(true);
                              if (EDIT_CATEGORY_PRESETS.has(rawVal)) field.onChange('');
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
                <Input id="nationality" placeholder="Indian" {...form.register('nationality')} />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* ── SECTION 02: ACADEMIC, ADDRESS & PHOTO ── */}
        <Card className="overflow-hidden rounded-2xl border-border/80">
          <CardHeader className="border-b border-border/80 bg-muted/35">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-info/20 bg-info-subtle text-info">
                <GraduationCap className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <span className="numeric text-xs font-semibold text-primary">02</span>
                  <span>Academic Placement &amp; Photo</span>
                </CardTitle>
                <CardDescription>Academic session, admission date, previous school, address, and photo.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-5 p-6">
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="edit-sessionId">
                  Academic Session <span className="text-destructive">*</span>
                </Label>
                <Controller
                  control={form.control}
                  name="sessionId"
                  render={({ field }) => (
                    <Select onValueChange={field.onChange} value={field.value || ''}>
                      <SelectTrigger id="edit-sessionId">
                        <SelectValue placeholder="Select academic session" />
                      </SelectTrigger>
                      <SelectContent>
                        {allSessions.map((session) => (
                          <SelectItem key={session.id} value={session.id}>
                            {session.name} {session.isCurrent ? '(Current)' : ''}
                          </SelectItem>
                        ))}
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
                <Label htmlFor="admissionDate">Admission Date</Label>
                <Input type="date" id="admissionDate" {...form.register('admissionDate')} />
                {form.formState.errors.admissionDate && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {form.formState.errors.admissionDate.message as string}
                  </p>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="previousSchool">Previous School (if any)</Label>
                <Input id="previousSchool" {...form.register('previousSchool')} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-academicLevel">Campus Wing (Junior / Senior)</Label>
                <Controller
                  control={form.control}
                  name="academicLevel"
                  render={({ field }) => (
                    <Select
                      onValueChange={(val) => field.onChange(val as BranchAcademicLevel)}
                      value={field.value || 'SENIOR'}
                    >
                      <SelectTrigger id="edit-academicLevel">
                        <SelectValue placeholder="Select Junior / Senior" />
                      </SelectTrigger>
                      <SelectContent>
                        {BRANCH_ACADEMIC_LEVELS.map((lvl) => (
                          <SelectItem key={lvl} value={lvl}>
                            {EDIT_LEVEL_LABELS.get(lvl) ?? lvl}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="address">Street / Locality Address</Label>
              <Input id="address" placeholder="House No., Street, Locality" {...form.register('address')} />
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="city">City</Label>
                <Input id="city" placeholder="Jaipur" {...form.register('city')} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="state">State</Label>
                <Input id="state" placeholder="Rajasthan" {...form.register('state')} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pincode">Pincode</Label>
                <Input id="pincode" placeholder="302001" className="numeric" {...form.register('pincode')} />
                {form.formState.errors.pincode && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {form.formState.errors.pincode.message}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 rounded-xl border border-border/80 bg-muted/25 p-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="emergencyContactName">Emergency Contact Name</Label>
                <Input
                  id="emergencyContactName"
                  placeholder="Alternate contact person"
                  {...form.register('emergencyContactName')}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="emergencyContactPhone">Emergency Contact Phone</Label>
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

            <div className="flex max-w-md flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-border bg-muted/35 p-6 text-center">
              <Avatar className="h-14 w-14 rounded-xl border border-primary/20">
                {(photoFile || (currentPhotoUrl && !currentPhotoUrl.includes('MASKED'))) && (
                  <AvatarImage
                    src={photoFile ? URL.createObjectURL(photoFile) : (currentPhotoUrl ?? undefined)}
                    alt={photoFile ? 'Preview' : 'Current profile'}
                    className="object-cover"
                  />
                )}
                <AvatarFallback className="rounded-xl bg-primary-subtle">
                  <User className="h-6 w-6 text-primary" aria-hidden="true" />
                </AvatarFallback>
              </Avatar>
              <h4 className="text-sm font-semibold text-foreground">Update Student Photo</h4>
              <p className="text-xs text-muted-foreground">
                Passport-sized photograph (Max 5MB, JPG/PNG).
              </p>
              <Input
                type="file"
                id="photo"
                accept="image/*"
                className="max-w-[260px] cursor-pointer"
                onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
              />
            </div>
          </CardContent>
        </Card>

        {/* ── SECTION 03: FINANCE & HOSTEL PREFERENCES ── */}
        <Card className="overflow-hidden rounded-2xl border-border/80">
          <CardHeader className="border-b border-border/80 bg-muted/35">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-success/20 bg-success-subtle text-success">
                <CreditCard className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <span className="numeric text-xs font-semibold text-primary">03</span>
                  <span>Finance &amp; Hostel Preferences</span>
                </CardTitle>
                <CardDescription>Discount rate, payment schedule, and boarding status.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-5 p-6">
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="discountPercent">Fee Discount (%)</Label>
                <Controller
                  control={form.control}
                  name="discountPercent"
                  render={({ field }) => (
                    <NumericInput
                      id="discountPercent"
                      allowDecimal
                      maxDecimals={2}
                      placeholder="0"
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
              </div>
              <div className="space-y-2">
                <Label htmlFor="paymentType">Payment Type</Label>
                <Controller
                  control={form.control}
                  name="paymentType"
                  render={({ field }) => (
                    <Select onValueChange={field.onChange} value={field.value as string}>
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

            <Controller
              control={form.control}
              name="isHosteler"
              render={({ field }) => (
                <div className="flex max-w-md flex-row items-start gap-3 rounded-xl border border-border bg-muted/30 p-4">
                  <Checkbox
                    id="isHosteler-edit"
                    checked={!!field.value}
                    onChange={field.onChange}
                    className="mt-0.5"
                  />
                  <div className="space-y-1 leading-none">
                    <Label htmlFor="isHosteler-edit" className="cursor-pointer">
                      Opt-in for Hostel &amp; Mess
                    </Label>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Hostel and mess fees will be applied to this student.
                    </p>
                  </div>
                </div>
              )}
            />

            {watchedEditIsHosteler && (
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-primary/25 bg-primary-subtle/25 p-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="edit-hostelRoomType">Hostel Room Type</Label>
                  <Controller
                    control={form.control}
                    name="hostelRoomType"
                    render={({ field }) => (
                      <Select
                        onValueChange={(val) => field.onChange(val as HostelRoomType)}
                        value={field.value || 'NON_AC'}
                      >
                        <SelectTrigger id="edit-hostelRoomType">
                          <SelectValue placeholder="Select AC / Non-AC" />
                        </SelectTrigger>
                        <SelectContent>
                          {HOSTEL_ROOM_TYPES.map((rt) => (
                            <SelectItem key={rt} value={rt}>
                              {EDIT_ROOM_TYPE_LABELS.get(rt) ?? rt}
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
                        id="hasLaundry-edit"
                        checked={Boolean(field.value)}
                        onChange={(e) => field.onChange(e.target.checked)}
                        className="mt-0.5"
                      />
                      <div className="space-y-1 leading-none">
                        <Label htmlFor="hasLaundry-edit" className="cursor-pointer">
                          Include Laundry Service (Amenities)
                        </Label>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          Tracks laundry service opt-in alongside hostel room type.
                        </p>
                      </div>
                    </div>
                  )}
                />
              </div>
            )}
          </CardContent>
        </Card>

        {/* ── SECTION 04: GUARDIAN CONTACTS ── */}
        <Card className="overflow-hidden rounded-2xl border-border/80">
          <CardHeader className="border-b border-border/80 bg-muted/35">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary-subtle text-primary">
                <Users className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <span className="numeric text-xs font-semibold text-primary">04</span>
                  <span>Guardians</span>
                </CardTitle>
                <CardDescription>Update guardian contacts while preserving verified records.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-5 p-6">
            {guardianFields.map((field, index) => {
              const guardianError = Array.isArray(form.formState.errors.guardians)
                ? form.formState.errors.guardians.at(index)
                : undefined;
              return (
              <div
                key={field.id}
                className="relative space-y-4 rounded-xl border border-border bg-muted/30 p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <span className="numeric flex h-6 w-6 items-center justify-center rounded-md border border-primary/25 bg-primary-subtle text-xs text-primary">
                      {index + 1}
                    </span>
                    Guardian {index + 1}
                  </h4>
                  {guardianFields.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove guardian ${index + 1}`}
                      className="text-destructive hover:bg-destructive-subtle hover:text-destructive"
                      onClick={() => removeGuardian(index)}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Guardian Name</Label>
                    <Input
                      form="edit-student-form"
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
                    <Label>Relationship</Label>
                    <Input
                      form="edit-student-form"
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
                    <Label>Phone</Label>
                    <Input
                      form="edit-student-form"
                      {...form.register(`guardians.${index}.phone` as const)}
                      placeholder="+91 9876543210"
                    />
                    {guardianError?.phone && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {guardianError.phone.message}
                      </p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label>Email (Optional)</Label>
                    <Input
                      type="email"
                      form="edit-student-form"
                      {...form.register(`guardians.${index}.email` as const)}
                      placeholder="Guardian Email (optional)"
                    />
                    {guardianError?.email && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {guardianError.email.message}
                      </p>
                    )}
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <Label>Occupation</Label>
                    <Input
                      form="edit-student-form"
                      {...form.register(`guardians.${index}.occupation` as const)}
                      placeholder="e.g. Engineer, Business"
                    />
                    {guardianError?.occupation && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {guardianError.occupation.message}
                      </p>
                    )}
                  </div>
                </div>

                <Controller
                  control={form.control}
                  name={`guardians.${index}.isPrimary` as const}
                  render={({ field: checkboxField }) => (
                    <div className="flex items-center gap-2 pt-1">
                      <Checkbox
                        id={`guardian-primary-${index}`}
                        checked={!!checkboxField.value}
                        onChange={(e) => {
                          if (e.target.checked) {
                            const currentGuardians = form.getValues('guardians');
                            if (currentGuardians) {
                              currentGuardians.forEach((_, i) =>
                                form.setValue(`guardians.${i}.isPrimary`, false)
                              );
                            }
                          }
                          checkboxField.onChange(e.target.checked);
                        }}
                      />
                      <Label htmlFor={`guardian-primary-${index}`} className="cursor-pointer">
                        Primary Guardian
                      </Label>
                    </div>
                  )}
                />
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
                  isPrimary: guardianFields.length === 0,
                })
              }
            >
              + Add Another Guardian
            </Button>
          </CardContent>

          <CardFooter className="flex flex-col-reverse gap-2 border-t border-border/80 bg-muted/35 p-6 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" asChild disabled={isSaving}>
              <Link href={`/students/${id}`}>Cancel</Link>
            </Button>
            <Button type="submit" form="edit-student-form" disabled={isSaving}>
              {isSaving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                'Save Changes'
              )}
            </Button>
          </CardFooter>
        </Card>
      </form>
    </div>
  );
}
