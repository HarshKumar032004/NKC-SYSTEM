'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { UpdateStudentSchema } from '@nkc/shared-types';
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
import { PageHeader } from '@/components/ui/page-header';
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

export default function EditStudentPage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;
  const queryClient = useQueryClient();

  const [isLoading, setIsLoading] = useState(true);
  const [studentDisplayName, setStudentDisplayName] = useState('Student');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [currentPhotoUrl, setCurrentPhotoUrl] = useState('');
  const [isUploading, setIsUploading] = useState(false);

  const form = useForm<z.input<typeof UpdateStudentSchema>>({
    resolver: zodResolver(UpdateStudentSchema),
  });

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

        form.reset({
          firstName: student.firstName || '',
          lastName: student.lastName || '',
          email: student.email || '',
          phone: student.phone || '',
          dob: student.dob ? (new Date(student.dob).toISOString().split('T')[0] as unknown as Date) : undefined,
          gender: student.gender || 'MALE',
          bloodGroup: student.bloodGroup || 'O_POS',
          address: student.address || '',
          aadharNumber: student.aadharNumber || '',
          admissionDate: student.admissionDate
            ? (new Date(student.admissionDate).toISOString().split('T')[0] as unknown as Date)
            : undefined,
          previousSchool: student.previousSchool || '',
          isHosteler: student.isHosteler || false,
          discountPercent: formatDecimal(student.discountPercent),
          paymentType: student.paymentType || 'LUMP_SUM',
          guardians:
            student.guardians?.map((g: LoadedGuardian) => ({
              id: g.id,
              name: g.name,
              relationship: g.relationship,
              phone: g.phone,
              email: g.email || '',
              occupation: g.occupation || '',
              isPrimary: g.isPrimary,
            })) || [],
        });
        setCurrentPhotoUrl(student.photoUrl || '');
        setIsLoading(false);
      })
      .catch((err) => {
        console.error(err);
        toast.error('Failed to load student details.');
        setIsLoading(false);
      });
  }, [id, form]);

  const onSubmit = async (data: z.input<typeof UpdateStudentSchema>) => {
    try {
      setIsUploading(true);
      let photoUrl = currentPhotoUrl;

      if (photoFile) {
        const intentRes = await apiClient.post<{ uploadUrl: string; fileKey: string }>(
          `/students/${id}/photo/upload-intent`,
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

        photoUrl = fileKey;
      }

      const payload: Record<string, unknown> = { ...data };
      const dobVal = payload.dob;
      if (!dobVal || dobVal === '' || Number.isNaN(new Date(String(dobVal)).getTime())) {
        delete payload.dob;
      }
      const admVal = payload.admissionDate;
      if (!admVal || admVal === '' || Number.isNaN(new Date(String(admVal)).getTime())) {
        delete payload.admissionDate;
      }
      if (!payload.phone || payload.phone === '') payload.phone = undefined;
      if (!payload.aadharNumber || payload.aadharNumber === '') payload.aadharNumber = undefined;

      payload.photoUrl = photoUrl || undefined;

      await apiClient.patch(`/students/${id}`, payload);
      await queryClient.invalidateQueries({ queryKey: ['student', id] });
      toast.success('Student details updated successfully.');
      router.push(`/students/${id}`);
    } catch (error: unknown) {
      console.error('Failed to update student:', error);
      setIsUploading(false);
      const raw = isAxiosError<{ message?: string | string[] }>(error)
        ? error.response?.data?.message
        : undefined;
      const msg = Array.isArray(raw) ? raw[0] : raw;
      toast.error(msg || 'Failed to update student. Please check inputs.');
    }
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
        onSubmit={form.handleSubmit(onSubmit)}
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
                <Label htmlFor="firstName">First Name</Label>
                <Input id="firstName" {...form.register('firstName')} />
                {form.formState.errors.firstName && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {form.formState.errors.firstName.message}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="lastName">Last Name</Label>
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
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" {...form.register('email')} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="phone">Phone Number</Label>
                <Input id="phone" {...form.register('phone')} />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-2">
                <Label htmlFor="dob">Date of Birth</Label>
                <Input
                  type="date"
                  id="dob"
                  {...form.register('dob', { valueAsDate: true })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="aadharNumber">Aadhaar Number</Label>
                <Input
                  id="aadharNumber"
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
                  <span>Academic History &amp; Photo</span>
                </CardTitle>
                <CardDescription>Admission date, residential address, and profile photograph.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-5 p-6">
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
                <Input id="previousSchool" {...form.register('previousSchool')} />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="address">Residential Address</Label>
              <Input id="address" {...form.register('address')} />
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
                <Input
                  type="number"
                  id="discountPercent"
                  className="numeric"
                  {...form.register('discountPercent', { valueAsNumber: true })}
                />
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
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <Label>Occupation</Label>
                    <Input
                      form="edit-student-form"
                      {...form.register(`guardians.${index}.occupation` as const)}
                      placeholder="e.g. Engineer, Business"
                    />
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
