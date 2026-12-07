'use client';

import { useState, type ChangeEvent, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BadgeCheck,
  Briefcase,
  Camera,
  CreditCard,
  Loader2,
  MapPin,
  Save,
  ShieldCheck,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  EMPLOYEE_CATEGORIES,
  EMPLOYEE_CATEGORY_LABELS,
  EMPLOYEE_STATUSES,
  EMPLOYEE_STATUS_LABELS,
  EMPLOYMENT_TYPES,
  EMPLOYMENT_TYPE_LABELS,
  PAYMENT_FREQUENCIES,
  PAYMENT_FREQUENCY_LABELS,
  resolveStaffGroup,
  type EmployeeCategory,
  type EmployeeStatus,
  type EmploymentType,
  type PaymentFrequency,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumericInput } from '@/components/ui/numeric-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

export interface EmployeeFormInitialData {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  category: EmployeeCategory;
  designation?: string | null;
  department?: string | null;
  photoUrl?: string | null;
  dob?: string | null;
  gender?: string | null;
  bloodGroup?: string | null;
  phone: string;
  alternatePhone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  joiningDate?: string | null;
  employmentType: EmploymentType;
  shiftTiming?: string | null;
  baseSalary: number;
  hourlyRate: number;
  paymentFrequency: PaymentFrequency;
  bankName?: string | null;
  bankAccountNo?: string | null;
  ifscCode?: string | null;
  upiId?: string | null;
  panNumber?: string | null;
  govIdType?: string | null;
  govIdLast4?: string | null;
  status: EmployeeStatus;
  notes?: string | null;
}

interface EmployeeFormProps {
  mode: 'create' | 'edit';
  initialData?: EmployeeFormInitialData;
}

const CATEGORY_LABEL_MAP = new Map<string, string>(Object.entries(EMPLOYEE_CATEGORY_LABELS));
const EMPLOYMENT_LABEL_MAP = new Map<string, string>(Object.entries(EMPLOYMENT_TYPE_LABELS));
const FREQUENCY_LABEL_MAP = new Map<string, string>(Object.entries(PAYMENT_FREQUENCY_LABELS));
const STATUS_LABEL_MAP = new Map<string, string>(Object.entries(EMPLOYEE_STATUS_LABELS));

const GENDER_OPTIONS = [
  { value: 'MALE', label: 'Male' },
  { value: 'FEMALE', label: 'Female' },
  { value: 'OTHER', label: 'Other' },
] as const;

const BLOOD_GROUP_OPTIONS = [
  { value: 'A_POS', label: 'A+' },
  { value: 'A_NEG', label: 'A-' },
  { value: 'B_POS', label: 'B+' },
  { value: 'B_NEG', label: 'B-' },
  { value: 'AB_POS', label: 'AB+' },
  { value: 'AB_NEG', label: 'AB-' },
  { value: 'O_POS', label: 'O+' },
  { value: 'O_NEG', label: 'O-' },
] as const;

const GOV_ID_OPTIONS = [
  'Aadhaar Card',
  'PAN Card',
  'Driving License',
  'Voter ID',
  'Passport',
] as const;

function toInputDate(value?: string | null): string {
  if (!value) return '';
  return value.slice(0, 10);
}

function paiseToRupeesString(paise?: number | null): string {
  if (!paise || paise <= 0) return '0';
  return String(Math.round(paise) / 100);
}

function rupeesStringToPaise(val: string): number {
  const num = Number.parseFloat(val || '0');
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export async function uploadEmployeeFileToR2(
  employeeId: string,
  file: File,
  purpose: 'PHOTO' | 'DOCUMENT',
  meta?: { docType?: string; title?: string },
) {
  const intentRes = await apiClient.post<{ uploadUrl: string; fileKey: string }>(
    `/employees/${employeeId}/upload-intent`,
    {
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      purpose,
      ...(meta?.docType ? { docType: meta.docType } : {}),
      ...(meta?.title ? { title: meta.title } : {}),
    },
  );

  const { uploadUrl, fileKey } = intentRes.data;
  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    body: file,
    headers: { 'Content-Type': file.type },
  });

  if (!putRes.ok) {
    throw new Error('Failed to upload file to Cloudflare R2 storage.');
  }

  const confirmRes = await apiClient.post(`/employees/${employeeId}/documents/confirm`, {
    fileKey,
    purpose,
    fileName: file.name,
    ...(meta?.docType ? { docType: meta.docType } : {}),
    ...(meta?.title ? { title: meta.title } : {}),
  });

  return confirmRes.data;
}

export function EmployeeForm({ mode, initialData }: EmployeeFormProps) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [firstName, setFirstName] = useState(initialData?.firstName ?? '');
  const [lastName, setLastName] = useState(initialData?.lastName ?? '');
  const [category, setCategory] = useState<EmployeeCategory>(initialData?.category ?? 'OFFICE_STAFF');
  const [designation, setDesignation] = useState(initialData?.designation ?? '');
  const [department, setDepartment] = useState(initialData?.department ?? '');
  const [joiningDate, setJoiningDate] = useState(
    toInputDate(initialData?.joiningDate) || new Date().toISOString().slice(0, 10),
  );
  const [employmentType, setEmploymentType] = useState<EmploymentType>(
    initialData?.employmentType ?? 'FULL_TIME',
  );
  const [shiftTiming, setShiftTiming] = useState(initialData?.shiftTiming ?? '');
  const [status, setStatus] = useState<EmployeeStatus>(initialData?.status ?? 'ACTIVE');

  const [phone, setPhone] = useState(initialData?.phone ?? '');
  const [alternatePhone, setAlternatePhone] = useState(initialData?.alternatePhone ?? '');
  const [email, setEmail] = useState(initialData?.email ?? '');
  const [dob, setDob] = useState(toInputDate(initialData?.dob));
  const [gender, setGender] = useState(initialData?.gender ?? 'UNSPECIFIED');
  const [bloodGroup, setBloodGroup] = useState(initialData?.bloodGroup ?? 'UNSPECIFIED');
  const [address, setAddress] = useState(initialData?.address ?? '');
  const [city, setCity] = useState(initialData?.city ?? '');
  const [stateVal, setStateVal] = useState(initialData?.state ?? '');
  const [pincode, setPincode] = useState(initialData?.pincode ?? '');
  const [emergencyContactName, setEmergencyContactName] = useState(
    initialData?.emergencyContactName ?? '',
  );
  const [emergencyContactPhone, setEmergencyContactPhone] = useState(
    initialData?.emergencyContactPhone ?? '',
  );

  const [baseSalaryRupees, setBaseSalaryRupees] = useState(
    paiseToRupeesString(initialData?.baseSalary),
  );
  const [hourlyRateRupees, setHourlyRateRupees] = useState(
    paiseToRupeesString(initialData?.hourlyRate),
  );
  const [paymentFrequency, setPaymentFrequency] = useState<PaymentFrequency>(
    initialData?.paymentFrequency ?? 'MONTHLY',
  );
  const [bankName, setBankName] = useState(initialData?.bankName ?? '');
  const [bankAccountNo, setBankAccountNo] = useState(initialData?.bankAccountNo ?? '');
  const [ifscCode, setIfscCode] = useState(initialData?.ifscCode ?? '');
  const [upiId, setUpiId] = useState(initialData?.upiId ?? '');
  const [panNumber, setPanNumber] = useState(initialData?.panNumber ?? '');
  const [govIdType, setGovIdType] = useState(initialData?.govIdType ?? 'NONE');
  const [govIdLast4, setGovIdLast4] = useState(initialData?.govIdLast4 ?? '');
  const [notes, setNotes] = useState(initialData?.notes ?? '');

  const [pendingPhotoFile, setPendingPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(
    initialData?.photoUrl ?? null,
  );
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);

  const staffGroup = resolveStaffGroup(category);
  const initials = `${firstName.trim().charAt(0) || 'E'}${lastName.trim().charAt(0) || ''}`.toUpperCase();

  const handlePhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast.error('Please upload a JPEG, PNG, or WebP profile photo.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('Profile photo size must be under 10 MB.');
      return;
    }

    const preview = URL.createObjectURL(file);
    setPhotoPreviewUrl(preview);

    if (mode === 'edit' && initialData?.id) {
      try {
        setIsUploadingPhoto(true);
        const result = await uploadEmployeeFileToR2(initialData.id, file, 'PHOTO');
        if (result?.photoUrl) {
          setPhotoPreviewUrl(result.photoUrl);
        }
        await queryClient.invalidateQueries({ queryKey: ['employee', initialData.id] });
        await queryClient.invalidateQueries({ queryKey: ['employees'] });
        toast.success('Employee photo updated.');
      } catch (err: unknown) {
        toast.error(getApiErrorMessage(err, 'Failed to upload profile photo.'));
      } finally {
        setIsUploadingPhoto(false);
      }
    } else {
      setPendingPhotoFile(file);
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        category,
        designation: designation.trim() || undefined,
        department: department.trim() || undefined,
        joiningDate: joiningDate || undefined,
        employmentType,
        shiftTiming: shiftTiming.trim() || undefined,
        status,
        phone: phone.trim(),
        alternatePhone: alternatePhone.trim() || undefined,
        email: email.trim() || undefined,
        dob: dob || undefined,
        gender: gender !== 'UNSPECIFIED' ? gender : undefined,
        bloodGroup: bloodGroup !== 'UNSPECIFIED' ? bloodGroup : undefined,
        address: address.trim() || undefined,
        city: city.trim() || undefined,
        state: stateVal.trim() || undefined,
        pincode: pincode.trim() || undefined,
        emergencyContactName: emergencyContactName.trim() || undefined,
        emergencyContactPhone: emergencyContactPhone.trim() || undefined,
        baseSalary: rupeesStringToPaise(baseSalaryRupees),
        hourlyRate: rupeesStringToPaise(hourlyRateRupees),
        paymentFrequency,
        bankName: bankName.trim() || undefined,
        bankAccountNo: bankAccountNo.trim() || undefined,
        ifscCode: ifscCode.trim() ? ifscCode.trim().toUpperCase() : undefined,
        upiId: upiId.trim() || undefined,
        panNumber: panNumber.trim() ? panNumber.trim().toUpperCase() : undefined,
        govIdType: govIdType !== 'NONE' ? govIdType : undefined,
        govIdLast4: govIdLast4.trim() || undefined,
        notes: notes.trim() || undefined,
      };

      if (mode === 'create') {
        const res = await apiClient.post<{ id: string }>('/employees', payload);
        if (pendingPhotoFile && res.data?.id) {
          try {
            await uploadEmployeeFileToR2(res.data.id, pendingPhotoFile, 'PHOTO');
          } catch (photoErr: unknown) {
            toast.warning(
              getApiErrorMessage(
                photoErr,
                'Employee profile saved, but photo upload failed. You can retry from the profile page.',
              ),
            );
          }
        }
        return res.data;
      }

      const res = await apiClient.patch<{ id: string }>(`/employees/${initialData?.id}`, payload);
      return res.data;
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['hr-overview'] });
      queryClient.invalidateQueries({ queryKey: ['teachers'] });
      queryClient.invalidateQueries({ queryKey: ['payroll-ledger'] });
      if (initialData?.id) {
        queryClient.invalidateQueries({ queryKey: ['employee', initialData.id] });
      }
      toast.success(
        mode === 'create'
          ? 'Employee record created and synced with HR & payroll.'
          : 'Employee details updated.',
      );
      router.push(`/employees/${saved?.id ?? initialData?.id}`);
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to save employee record.'));
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim()) {
      toast.error('First name and last name are required.');
      return;
    }
    if (!phone.trim()) {
      toast.error('Primary phone number is required.');
      return;
    }
    saveMutation.mutate();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Identity & Role */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Briefcase className="h-4 w-4 text-primary" />
              Identity &amp; Operational Role
            </CardTitle>
            <CardDescription>
              Teaching roles automatically synchronize with Academic Faculty &amp; Timetable.
            </CardDescription>
          </div>
          <Badge variant={staffGroup === 'TEACHING' ? 'default' : 'secondary'}>
            {staffGroup === 'TEACHING' ? 'Teaching & Academic' : 'Office & Support Staff'}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex flex-col gap-4 rounded-xl border border-border bg-muted/30 p-4 sm:flex-row sm:items-center">
            <Avatar className="h-20 w-20 border border-border">
              {photoPreviewUrl ? <AvatarImage src={photoPreviewUrl} alt="Employee photo" /> : null}
              <AvatarFallback className="text-lg font-semibold">{initials}</AvatarFallback>
            </Avatar>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Label
                  htmlFor="employee-photo-input"
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground shadow-xs hover:bg-muted"
                >
                  {isUploadingPhoto ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" />
                  )}
                  {photoPreviewUrl ? 'Replace Photo' : 'Upload Photo'}
                </Label>
                <input
                  id="employee-photo-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoChange}
                  className="hidden"
                  disabled={isUploadingPhoto}
                />
                {initialData?.employeeCode ? (
                  <Badge variant="outline" className="font-mono text-xs">
                    {initialData.employeeCode}
                  </Badge>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">
                JPEG, PNG, or WebP up to 10 MB. Stored securely in Cloudflare R2.
              </p>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="emp-first-name">First Name *</Label>
              <Input
                id="emp-first-name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="e.g. Rajesh"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-last-name">Last Name *</Label>
              <Input
                id="emp-last-name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="e.g. Kumar"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-category">Staff Category *</Label>
              <Select
                value={category}
                onValueChange={(val) => setCategory(val as EmployeeCategory)}
              >
                <SelectTrigger id="emp-category">
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  {EMPLOYEE_CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {CATEGORY_LABEL_MAP.get(cat) ?? cat}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="emp-designation">Designation / Title</Label>
              <Input
                id="emp-designation"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="e.g. Senior Physics Faculty / Night Guard"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-department">Department</Label>
              <Input
                id="emp-department"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="e.g. Science / Administration / Security"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-joining-date">Joining Date</Label>
              <Input
                id="emp-joining-date"
                type="date"
                value={joiningDate}
                onChange={(e) => setJoiningDate(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="emp-employment-type">Employment Type</Label>
              <Select
                value={employmentType}
                onValueChange={(val) => setEmploymentType(val as EmploymentType)}
              >
                <SelectTrigger id="emp-employment-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EMPLOYMENT_TYPES.map((typeVal) => (
                    <SelectItem key={typeVal} value={typeVal}>
                      {EMPLOYMENT_LABEL_MAP.get(typeVal) ?? typeVal}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-shift">Shift Timing</Label>
              <Input
                id="emp-shift"
                value={shiftTiming}
                onChange={(e) => setShiftTiming(e.target.value)}
                placeholder="e.g. 08:00 AM - 06:00 PM"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-status">Employment Status</Label>
              <Select
                value={status}
                onValueChange={(val) => setStatus(val as EmployeeStatus)}
              >
                <SelectTrigger id="emp-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EMPLOYEE_STATUSES.map((st) => (
                    <SelectItem key={st} value={st}>
                      {STATUS_LABEL_MAP.get(st) ?? st}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Contact, Address & Personal */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <User className="h-4 w-4 text-primary" />
            Contact, Personal &amp; Emergency Details
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="emp-phone">Primary Phone *</Label>
              <Input
                id="emp-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-alt-phone">Alternate Phone</Label>
              <Input
                id="emp-alt-phone"
                value={alternatePhone}
                onChange={(e) => setAlternatePhone(e.target.value)}
                placeholder="Optional alternate contact"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-email">Email Address</Label>
              <Input
                id="emp-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="emp-dob">Date of Birth</Label>
              <Input
                id="emp-dob"
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-gender">Gender</Label>
              <Select value={gender} onValueChange={setGender}>
                <SelectTrigger id="emp-gender">
                  <SelectValue placeholder="Select gender" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="UNSPECIFIED">Not specified</SelectItem>
                  {GENDER_OPTIONS.map((g) => (
                    <SelectItem key={g.value} value={g.value}>
                      {g.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-blood">Blood Group</Label>
              <Select value={bloodGroup} onValueChange={setBloodGroup}>
                <SelectTrigger id="emp-blood">
                  <SelectValue placeholder="Select blood group" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="UNSPECIFIED">Not specified</SelectItem>
                  {BLOOD_GROUP_OPTIONS.map((bg) => (
                    <SelectItem key={bg.value} value={bg.value}>
                      {bg.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="emp-address" className="flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
              Residential Address
            </Label>
            <Input
              id="emp-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="House / Street / Locality"
            />
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="emp-city">City</Label>
              <Input
                id="emp-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="City"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-state">State</Label>
              <Input
                id="emp-state"
                value={stateVal}
                onChange={(e) => setStateVal(e.target.value)}
                placeholder="State"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-pincode">PIN Code</Label>
              <Input
                id="emp-pincode"
                value={pincode}
                onChange={(e) => setPincode(e.target.value)}
                placeholder="e.g. 122001"
                maxLength={12}
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="emp-ec-name">Emergency Contact Name</Label>
              <Input
                id="emp-ec-name"
                value={emergencyContactName}
                onChange={(e) => setEmergencyContactName(e.target.value)}
                placeholder="Spouse / Family member"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-ec-phone">Emergency Contact Phone</Label>
              <Input
                id="emp-ec-phone"
                value={emergencyContactPhone}
                onChange={(e) => setEmergencyContactPhone(e.target.value)}
                placeholder="Emergency contact phone"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Salary & Payment Setup */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <CreditCard className="h-4 w-4 text-primary" />
            Salary &amp; Payout Details
          </CardTitle>
          <CardDescription>
            Monthly salary defaults automatically into HR Payroll Runs for active employees.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="emp-base-salary">Base Salary (₹)</Label>
              <NumericInput
                id="emp-base-salary"
                value={baseSalaryRupees}
                onValueChange={setBaseSalaryRupees}
                allowDecimal
                maxDecimals={2}
                placeholder="e.g. 25000"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-hourly-rate">Hourly Rate (₹ / hr, optional)</Label>
              <NumericInput
                id="emp-hourly-rate"
                value={hourlyRateRupees}
                onValueChange={setHourlyRateRupees}
                allowDecimal
                maxDecimals={2}
                placeholder="0 for fixed salary"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-pay-freq">Payment Frequency</Label>
              <Select
                value={paymentFrequency}
                onValueChange={(val) => setPaymentFrequency(val as PaymentFrequency)}
              >
                <SelectTrigger id="emp-pay-freq">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_FREQUENCIES.map((freq) => (
                    <SelectItem key={freq} value={freq}>
                      {FREQUENCY_LABEL_MAP.get(freq) ?? freq}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="emp-bank-name">Bank Name</Label>
              <Input
                id="emp-bank-name"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. HDFC Bank / SBI"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-bank-acc">Account Number</Label>
              <Input
                id="emp-bank-acc"
                value={bankAccountNo}
                onChange={(e) => setBankAccountNo(e.target.value)}
                placeholder="Bank account number"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-ifsc">IFSC Code</Label>
              <Input
                id="emp-ifsc"
                value={ifscCode}
                onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                placeholder="e.g. HDFC0001234"
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="emp-upi">UPI ID</Label>
              <Input
                id="emp-upi"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="e.g. name@okaxis"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-pan">PAN Number</Label>
              <Input
                id="emp-pan"
                value={panNumber}
                onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                placeholder="ABCDE1234F"
                maxLength={20}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Verification & Internal Notes */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-primary" />
            ID Verification &amp; Notes
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="emp-gov-type">Primary ID Document</Label>
              <Select value={govIdType} onValueChange={setGovIdType}>
                <SelectTrigger id="emp-gov-type">
                  <SelectValue placeholder="Select ID type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">Not provided</SelectItem>
                  {GOV_ID_OPTIONS.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emp-gov-last4">Document Last 4 Characters</Label>
              <Input
                id="emp-gov-last4"
                value={govIdLast4}
                onChange={(e) => setGovIdLast4(e.target.value)}
                placeholder="e.g. 4829"
                maxLength={10}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="emp-notes">Internal HR / Operations Notes</Label>
            <Textarea
              id="emp-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Shift handover instructions, police verification status, or remarks..."
            />
          </div>
        </CardContent>
      </Card>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <Button type="button" variant="outline" asChild>
          <Link href={initialData?.id ? `/employees/${initialData.id}` : '/employees'}>
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Cancel
          </Link>
        </Button>

        <Button type="submit" disabled={saveMutation.isPending}>
          {saveMutation.isPending ? (
            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
          ) : mode === 'create' ? (
            <BadgeCheck className="mr-1.5 h-4 w-4" />
          ) : (
            <Save className="mr-1.5 h-4 w-4" />
          )}
          {mode === 'create' ? 'Create Employee Record' : 'Save Changes'}
        </Button>
      </div>
    </form>
  );
}
