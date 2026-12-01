'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { CreateStudentSchema } from '@nkc/shared-types';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  FileText,
  FolderUp,
  GraduationCap,
  Loader2,
  Trash2,
  Upload,
  User,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { MultiSelect } from '@/components/ui/multi-select';
import { PageHeader } from '@/components/ui/page-header';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

const STEPS = [
  { id: 1, code: '01', name: 'Personal Details', subtitle: 'Identity & contact', icon: User },
  { id: 2, code: '02', name: 'Guardians', subtitle: 'Emergency & parent info', icon: Users },
  { id: 3, code: '03', name: 'Academic & Allocation', subtitle: 'Batch & photo', icon: GraduationCap },
  { id: 4, code: '04', name: 'Finance & Hostel', subtitle: 'Fee structures & terms', icon: CreditCard },
  { id: 5, code: '05', name: 'Documents', subtitle: 'R2 vault attachments', icon: FolderUp },
] as const;

interface BatchItem {
  id: string;
  name: string;
}

interface FeeStructureItem {
  id: string;
  name: string;
  totalAmount: number;
}

function NewStudentPageContent() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const activeBranchId = useAuthStore((state) => state.activeBranchId);
  const [batches, setBatches] = useState<BatchItem[]>([]);
  const [feeStructures, setFeeStructures] = useState<FeeStructureItem[]>([]);
  const [documents, setDocuments] = useState<{ file: File; name: string }[]>([]);
  const [currentDocType, setCurrentDocType] = useState('Aadhar Card');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const searchParams = useSearchParams();
  const leadId = searchParams.get('leadId');
  const nameParam = searchParams.get('name') || '';
  const phoneParam = searchParams.get('phone') || '';
  const emailParam = searchParams.get('email') || '';

  const nameParts = nameParam.split(' ');
  const initialFirstName = nameParts[0] || '';
  const initialLastName = nameParts.slice(1).join(' ') || '';

  const form = useForm<
    z.input<typeof CreateStudentSchema>,
    unknown,
    z.infer<typeof CreateStudentSchema>
  >({
    resolver: zodResolver(CreateStudentSchema),
    defaultValues: {
      firstName: initialFirstName,
      lastName: initialLastName,
      gender: 'MALE',
      bloodGroup: 'O_POS',
      branchId: activeBranchId || '',
      guardians: [
        { name: '', relationship: 'Father', phone: '', email: '', occupation: '', isPrimary: true },
      ],
      batchId: '',
      email: emailParam,
      phone: phoneParam,
      aadharNumber: '',
      admissionDate: new Date(),
      previousSchool: '',
      isHosteler: false,
      discountPercent: 0,
      paymentType: 'LUMP_SUM',
      leadId: leadId || undefined,
    },
  });

  useEffect(() => {
    if (activeBranchId) {
      form.setValue('branchId', activeBranchId);
      apiClient
        .get<BatchItem[]>(`/operations/batches?branchId=${activeBranchId}`)
        .then((res) => setBatches(res.data))
        .catch(console.error);
      apiClient
        .get<FeeStructureItem[]>(`/fees/structures?branchId=${activeBranchId}`)
        .then((res) => setFeeStructures(res.data))
        .catch(console.error);
    }
  }, [activeBranchId, form]);

  const { fields: guardianFields, append: appendGuardian, remove: removeGuardian } = useFieldArray({
    control: form.control,
    name: 'guardians',
  });

  const onSubmit = async (data: z.infer<typeof CreateStudentSchema>) => {
    try {
      setIsUploading(true);

      const res = await apiClient.post<{ id: string }>('/students', {
        ...data,
        aadharNumber: data.aadharNumber || undefined,
        email: data.email || undefined,
        phone: data.phone || undefined,
        previousSchool: data.previousSchool || undefined,
        address: data.address || undefined,
        leadId: leadId || undefined,
      });
      const studentId = res.data.id;

      if (photoFile) {
        try {
          const intentRes = await apiClient.post<{ uploadUrl: string; fileKey: string }>(
            `/students/${studentId}/photo/upload-intent`,
            {
              mimeType: photoFile.type,
              sizeBytes: photoFile.size,
            }
          );

          const { uploadUrl, fileKey } = intentRes.data;

          const uploadRes = await fetch(uploadUrl, {
            method: 'PUT',
            body: photoFile,
            headers: { 'Content-Type': photoFile.type },
          });

          if (!uploadRes.ok) throw new Error('Failed to upload photo');

          await apiClient.patch(`/students/${studentId}`, {
            photoUrl: fileKey,
          });
        } catch (e) {
          console.error('Failed to upload photo:', e);
          toast.error('Student created, but photo upload failed.');
        }
      }

      if (documents.length > 0) {
        await Promise.all(
          documents.map(async (doc) => {
            try {
              const intentRes = await apiClient.post<{ uploadUrl: string; fileKey: string }>(
                `/students/${studentId}/documents/upload-intent`,
                {
                  fileName: doc.file.name,
                  mimeType: doc.file.type,
                  sizeBytes: doc.file.size,
                }
              );

              const { uploadUrl, fileKey } = intentRes.data;

              const uploadRes = await fetch(uploadUrl, {
                method: 'PUT',
                body: doc.file,
                headers: { 'Content-Type': doc.file.type },
              });

              if (!uploadRes.ok) throw new Error('Failed to upload document');

              await apiClient.post(`/students/${studentId}/documents/confirm`, {
                fileKey,
                documentType: doc.name,
              });
            } catch (e) {
              console.error(`Failed to upload ${doc.name}:`, e);
              throw new Error(`Failed to upload document ${doc.name}.`);
            }
          })
        );
      }

      toast.success('Student admitted and enrolled.');
      router.push(`/students/${studentId}`);
    } catch (error: unknown) {
      console.error('Failed to create student:', error);
      setIsUploading(false);
      toast.error(getApiErrorMessage(error, 'Failed to create student or upload documents.'));
      router.push('/students');
    }
  };

  const onInvalid = (errors: Record<string, unknown>) => {
    const errorFields = Object.keys(errors).join(', ');
    toast.error(`Please fix errors before submitting. Check fields: ${errorFields}`);

    if (
      errors.firstName ||
      errors.lastName ||
      errors.dob ||
      errors.gender ||
      errors.bloodGroup ||
      errors.email ||
      errors.phone ||
      errors.aadharNumber ||
      errors.admissionDate ||
      errors.previousSchool
    ) {
      setStep(1);
    } else if (errors.guardians) {
      setStep(2);
    } else if (errors.batchId || errors.branchId) {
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
            ? 'Converting qualified admissions lead into an active branch student.'
            : 'Complete the 5-stage admission record to enroll a new student.'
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

      {/* ── EDITORIAL STEPPER RAIL ── */}
      <nav aria-label="Enrollment steps" className="rounded-xl border border-border bg-card p-4 shadow-xs">
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {STEPS.map((s) => {
            const isComplete = step > s.id;
            const isCurrent = step === s.id;
            const StepIcon = s.icon;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setStep(s.id)}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-lg border p-2.5 text-left transition-[background-color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isCurrent
                      ? 'border-primary/40 bg-primary-subtle/70 text-foreground'
                      : isComplete
                        ? 'border-emerald-500/25 bg-emerald-500/5 text-foreground hover:bg-muted/60'
                        : 'border-border/70 bg-muted/30 text-muted-foreground hover:bg-muted/60'
                  )}
                >
                  <span
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-xs font-semibold',
                      isComplete
                        ? 'border-primary bg-primary text-primary-foreground'
                        : isCurrent
                          ? 'border-primary/40 bg-card text-primary'
                          : 'border-border bg-card text-muted-foreground'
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

      {/* ── MAIN FORM CARD ── */}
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
                    <Label htmlFor="email">Email</Label>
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
                    <Label htmlFor="phone">Phone Number</Label>
                    <Input id="phone" placeholder="+91 9876543210" {...form.register('phone')} />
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
                    <Label htmlFor="aadharNumber">Aadhaar Number</Label>
                    <Input
                      id="aadharNumber"
                      placeholder="1234 5678 9012"
                      className="numeric"
                      {...form.register('aadharNumber')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="gender">Gender</Label>
                    <Controller
                      control={form.control}
                      name="gender"
                      render={({ field }) => (
                        <Select onValueChange={field.onChange} defaultValue={field.value}>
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
                        <Select onValueChange={field.onChange} defaultValue={field.value}>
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
                        <Label>Email</Label>
                        <Input
                          type="email"
                          {...form.register(`guardians.${index}.email` as const)}
                          placeholder="Guardian Email (optional)"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Occupation</Label>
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
                    <Label htmlFor="admissionDate">Admission Date</Label>
                    <Input
                      type="date"
                      id="admissionDate"
                      {...form.register('admissionDate', { valueAsDate: true })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="previousSchool">Previous School (if any)</Label>
                    <Input
                      id="previousSchool"
                      placeholder="St. Xavier's High School"
                      {...form.register('previousSchool')}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="batchId">
                      Course / Batch Allocation <span className="text-destructive">*</span>
                    </Label>
                    <Controller
                      control={form.control}
                      name="batchId"
                      render={({ field }) => (
                        <Select onValueChange={field.onChange} value={field.value}>
                          <SelectTrigger id="batchId">
                            <SelectValue placeholder="Select an academic batch" />
                          </SelectTrigger>
                          <SelectContent>
                            {batches.map((batch) => (
                              <SelectItem key={batch.id} value={batch.id}>
                                {batch.name}
                              </SelectItem>
                            ))}
                            {batches.length === 0 && (
                              <SelectItem value="none" disabled>
                                No batches found
                              </SelectItem>
                            )}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    <p className="text-xs text-muted-foreground">
                      Batch allocation determines base curriculum subjects and attendance registers.
                    </p>
                    {form.formState.errors.batchId && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {form.formState.errors.batchId.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="address">Residential Address</Label>
                    <Input
                      id="address"
                      placeholder="123 Main Street, City"
                      {...form.register('address')}
                    />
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
                  <h4 className="text-sm font-semibold text-foreground">Upload Student Photo</h4>
                  <p className="max-w-sm text-xs text-muted-foreground">
                    Passport-sized photograph (Max 5MB, JPG/PNG). Uploaded directly to encrypted vault.
                  </p>
                  <Input
                    type="file"
                    id="photo"
                    accept="image/*"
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
                    <Label htmlFor="paymentType">Payment Type</Label>
                    <Controller
                      control={form.control}
                      name="paymentType"
                      render={({ field }) => (
                        <Select onValueChange={field.onChange} defaultValue={field.value}>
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

                <div className="space-y-2">
                  <Label htmlFor="feeStructureIds">Applicable Fee Structures (Required)</Label>
                  <Controller
                    control={form.control}
                    name="feeStructureIds"
                    render={({ field }) => (
                      <MultiSelect
                        id="feeStructureIds"
                        options={feeStructures.map((f) => ({
                          label: `${f.name} (${formatCurrencyFromPaise(f.totalAmount)})`,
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

                <div className="max-w-sm space-y-2">
                  <Label htmlFor="discountPercent">Fee Discount (%)</Label>
                  <Controller
                    control={form.control}
                    name="discountPercent"
                    render={({ field }) => (
                      <Input
                        id="discountPercent"
                        type="number"
                        placeholder="e.g. 10"
                        min="0"
                        max="100"
                        className="numeric"
                        value={(field.value as string | number) || ''}
                        onChange={(e) => field.onChange(Number.parseFloat(e.target.value) || 0)}
                      />
                    )}
                  />
                  <p className="text-xs text-muted-foreground">
                    Applied to tuition fee structures (excludes boarding/mess fees).
                  </p>
                </div>
              </div>
            )}

            {/* STEP 5: Documents */}
            {step === 5 && (
              <div className="space-y-5">
                <div className="flex flex-col gap-4 rounded-xl border border-border bg-muted/30 p-5">
                  <div>
                    <h4 className="text-sm font-semibold text-foreground">
                      Stage Academic Documents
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
                          'doc-file-input'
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
              onClick={() => setStep((s) => Math.min(STEPS.length, s + 1))}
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
