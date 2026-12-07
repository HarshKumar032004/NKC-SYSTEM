'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { extractApiErrorStatus, getApiErrorMessage } from '@/lib/api-error';
import {
  Activity,
  ArrowLeft,
  ArrowRightLeft,
  BarChart3,
  Briefcase,
  Building2,
  CalendarDays,
  Camera,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Download,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  Mail,
  MapPin,
  Package,
  Pencil,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { INVENTORY_CATEGORY_LABELS } from '@nkc/shared-types';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { formatDecimal } from '@/lib/formatters/decimal';
import { formatSensitiveIdentifier } from '@/lib/formatters/sensitive';
import { useTheme } from '@/components/theme/theme-provider';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge, StatusBadge } from '@/components/ui/badge';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/state-patterns';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

interface StudentGuardian {
  id: string;
  name: string;
  relationship: string;
  phone: string;
  email?: string | null;
  occupation?: string | null;
  isPrimary?: boolean;
}

interface StudentEnrollment {
  id: string;
  status: string;
  enrolledAt: string;
  batch?: {
    id: string;
    name: string;
    course?: {
      id: string;
      name: string;
      code?: string;
    } | null;
    session?: {
      id: string;
      name: string;
      isCurrent?: boolean;
    } | null;
  } | null;
}

interface StudentDocument {
  id: string;
  fileName: string;
  uploadedAt: string;
  sizeBytes: number;
}

interface StudentExamResult {
  id: string;
  marksObtained: number;
  isAbsent?: boolean;
  remarks?: string | null;
  examId: string;
  subjectId?: string;
  exam: {
    id?: string;
    name: string;
    examDate: string;
    totalMarks?: number;
    status?: string;
    session?: { id: string; name: string; isCurrent?: boolean } | null;
    batch?: {
      id: string;
      name: string;
      course?: { id?: string; name: string; code?: string | null } | null;
    } | null;
    room?: {
      id: string;
      name: string;
      roomType?: string;
      floor?: string | null;
      building?: string | null;
    } | null;
  };
  subject: {
    id?: string;
    name: string;
    maxMarks: number;
    passingMarks?: number;
  };
}

interface StudentExamSubjectSummary {
  id: string;
  subjectId: string | null;
  subjectName: string;
  marksObtained: number;
  maxMarks: number;
  passingMarks: number;
  isAbsent: boolean;
  remarks: string | null;
  passed: boolean;
  percentage: number;
}

interface StudentExamHistoryItem {
  examId: string;
  examName: string;
  examDate: string;
  status: string;
  session: { id: string; name: string; isCurrent?: boolean } | null;
  batch: { id: string; name: string } | null;
  course: { id?: string; name: string; code?: string | null } | null;
  room: {
    id: string;
    name: string;
    roomType?: string;
    floor?: string | null;
    building?: string | null;
  } | null;
  totalObtained: number;
  totalMaxMarks: number;
  percentage: number;
  grade: string;
  passed: boolean;
  subjects: StudentExamSubjectSummary[];
}

interface StudentPerformanceSummary {
  examsAttempted: number;
  examsPassed: number;
  averagePercentage: number;
  highestPercentage: number | null;
  latestPercentage: number | null;
}

interface StudentAuditEntry {
  id: string;
  action: string;
  createdAt: string;
  user?: { email?: string | null } | null;
}

interface StudentIssuedInventoryItem {
  id: string;
  issueType: string;
  quantity: number;
  isPaid: boolean;
  unitPrice: number;
  totalAmount: number;
  issuedAt: string;
  recipientNote?: string | null;
  item: {
    id: string;
    name: string;
    sku: string;
    category: string;
    unit: string;
    price: number;
  };
  session?: { id: string; name: string } | null;
  issuedBy?: { id: string; name?: string | null; email: string } | null;
  feeInstallment?: {
    id: string;
    amountDue: number;
    amountPaid: number;
    status: string;
    dueDate: string;
  } | null;
}

interface StudentProfile {
  id: string;
  firstName: string;
  lastName: string;
  enrollmentNumber: string;
  status: string;
  dob: string;
  gender: string;
  bloodGroup?: string | null;
  category?: string | null;
  nationality?: string | null;
  photoUrl?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  email?: string | null;
  phone?: string | null;
  aadharNumber?: string | null;
  admissionDate?: string | null;
  previousSchool?: string | null;
  isHosteler: boolean;
  discountPercent: unknown;
  paymentType: string;
  courseId?: string | null;
  sessionId?: string | null;
  course?: { id: string; name: string; code?: string } | null;
  session?: { id: string; name: string; isCurrent?: boolean } | null;
  guardians: StudentGuardian[];
  enrollments: StudentEnrollment[];
  documents: StudentDocument[];
  examResults: StudentExamResult[];
  examHistory?: StudentExamHistoryItem[];
  performanceSummary?: StudentPerformanceSummary;
  issuedInventory?: StudentIssuedInventoryItem[];
  auditHistory: StudentAuditEntry[];
}

interface BatchOption {
  id: string;
  name: string;
  course?: { name?: string } | null;
}

function formatDate(value?: string | null) {
  if (!value) return 'Not provided';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not provided';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function formatDateTime(value?: string | null) {
  if (!value) return 'Not provided';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not provided';
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function formatEnumLabel(value?: string | null) {
  if (!value) return 'Not provided';
  return value
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatFileSize(value: number) {
  if (!Number.isFinite(value) || value < 0) return 'Unknown size';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

function calculateAge(dobString?: string | null): number | null {
  if (!dobString) return null;
  const dob = new Date(dobString);
  if (Number.isNaN(dob.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const monthDiff = today.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

function getActiveEnrollment(enrollments: StudentEnrollment[]) {
  return enrollments.find((enrollment) => enrollment.status === 'ACTIVE');
}

function getInitials(firstName: string, lastName: string) {
  const first = firstName?.trim().charAt(0) ?? '';
  const last = lastName?.trim().charAt(0) ?? '';
  return `${first}${last}`.toUpperCase() || 'S';
}

function getFileTypeMeta(fileName: string) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) {
    return {
      label: 'PDF',
      icon: FileText,
      badgeTone: 'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300',
    };
  }
  if (lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.webp')) {
    return {
      label: 'IMG',
      icon: FileImage,
      badgeTone: 'border-teal-500/25 bg-teal-500/10 text-teal-700 dark:text-teal-300',
    };
  }
  if (lower.endsWith('.csv') || lower.endsWith('.xlsx')) {
    return {
      label: 'SHEET',
      icon: FileSpreadsheet,
      badgeTone: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    };
  }
  return {
    label: 'FILE',
    icon: FileArchive,
    badgeTone: 'border-border bg-muted text-muted-foreground',
  };
}

function DetailItem({
  label,
  children,
  className = '',
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1 break-words text-sm text-foreground">{children}</dd>
    </div>
  );
}

function ProfileSectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-base font-semibold leading-snug tracking-tight text-foreground">
      {children}
    </h2>
  );
}

function ContactValue({
  type,
  value,
  studentName,
}: {
  type: 'email' | 'phone';
  value: string;
  studentName: string;
}) {
  const href = type === 'email' ? `mailto:${value}` : `tel:${value}`;
  const Icon = type === 'email' ? Mail : Phone;

  return (
    <a
      href={href}
      aria-label={`${type === 'email' ? 'Email' : 'Call'} ${studentName}`}
      className={cn(
        'inline-flex max-w-full items-start gap-2 break-words text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        type === 'phone' && 'numeric'
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="break-words">{value}</span>
    </a>
  );
}

function ProfileSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="mx-auto flex w-full max-w-7xl flex-col gap-6"
    >
      <div className="space-y-3">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Card aria-hidden="true" className="rounded-2xl">
        <CardContent className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center">
          <Skeleton className="h-24 w-24 shrink-0 rounded-2xl" />
          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex gap-2">
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-5 w-24" />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          </div>
        </CardContent>
      </Card>
      <Skeleton className="h-11 w-full rounded-xl" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
        <Card aria-hidden="true" className="h-72" />
        <Card aria-hidden="true" className="h-72" />
      </div>
    </div>
  );
}

function StudentSummary({
  student,
  isPhotoUploading,
  photoInputRef,
  onPhotoUpload,
  isExportingPii,
  onExportPii,
}: {
  student: StudentProfile;
  isPhotoUploading: boolean;
  photoInputRef: React.RefObject<HTMLInputElement | null>;
  onPhotoUpload: (event: ChangeEvent<HTMLInputElement>) => void;
  isExportingPii: boolean;
  onExportPii: () => void;
}) {
  const studentName = `${student.firstName} ${student.lastName}`;
  const activeEnrollment = getActiveEnrollment(student.enrollments);
  const activeBatch = activeEnrollment?.batch?.name;
  const hasUsablePhoto = Boolean(student.photoUrl && !student.photoUrl.includes('MASKED'));

  return (
    <section
      aria-label="Student summary"
      className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs"
    >
      <div className="h-1.5 w-full bg-primary/80" aria-hidden="true" />
      <div className="flex flex-col gap-6 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          {/* Avatar + Photo Upload Overlay */}
          <div className="relative h-20 w-20 shrink-0 sm:h-24 sm:w-24">
            <Avatar className="h-full w-full rounded-2xl border border-border shadow-xs">
              {hasUsablePhoto ? (
                <AvatarImage src={student.photoUrl ?? undefined} alt={`${studentName} profile`} />
              ) : null}
              <AvatarFallback className="rounded-2xl bg-primary-subtle text-xl font-semibold text-primary">
                {getInitials(student.firstName, student.lastName)}
              </AvatarFallback>
            </Avatar>
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              disabled={isPhotoUploading}
              aria-label="Upload student photo"
              title="Update student photo"
              className="absolute -bottom-1.5 -right-1.5 flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card text-foreground shadow-sm transition-colors hover:border-primary hover:bg-primary-subtle hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              {isPhotoUploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
              ) : (
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={onPhotoUpload}
            />
          </div>

          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={student.status} />
              <Badge variant="outline">{formatEnumLabel(student.gender)}</Badge>
              {student.course?.name && <Badge variant="info">{student.course.name}</Badge>}
              {student.session?.name && (
                <Badge variant="outline" className="numeric">
                  Session {student.session.name}
                </Badge>
              )}
              {student.isHosteler && <Badge variant="info">Hosteler</Badge>}
            </div>

            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-5">
              <DetailItem label="Enrollment number">
                <span className="numeric font-semibold text-foreground">
                  {student.enrollmentNumber}
                </span>
              </DetailItem>
              <DetailItem label="Course">
                {student.course?.name ||
                  activeEnrollment?.batch?.course?.name || (
                    <span className="text-muted-foreground">Not assigned</span>
                  )}
              </DetailItem>
              <DetailItem label="Academic session">
                {student.session?.name ? (
                  <span className="numeric font-medium text-foreground">
                    {student.session.name}
                  </span>
                ) : (
                  <span className="text-muted-foreground">Not assigned</span>
                )}
              </DetailItem>
              <DetailItem label="Active batch">
                {activeBatch ? (
                  <Badge variant="primary" className="font-medium">
                    {activeBatch}
                  </Badge>
                ) : (
                  <span className="text-muted-foreground">No active batch</span>
                )}
              </DetailItem>
              <DetailItem label="Admission date">
                <time className="numeric" dateTime={student.admissionDate ?? undefined}>
                  {formatDate(student.admissionDate)}
                </time>
              </DetailItem>
            </dl>
          </div>
        </div>

        {/* Contact & Quick Action Strip */}
        <div className="flex flex-col gap-3 border-t border-border/80 pt-4 lg:items-end lg:border-t-0 lg:pt-0">
          <div className="flex flex-wrap gap-2">
            {student.phone && (
              <a
                href={`tel:${student.phone}`}
                className="numeric inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary/35 hover:bg-primary-subtle/50"
              >
                <Phone className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                {student.phone}
              </a>
            )}
            {student.email && (
              <a
                href={`mailto:${student.email}`}
                className="inline-flex max-w-[14rem] items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary/35 hover:bg-primary-subtle/50"
              >
                <Mail className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span className="truncate">{student.email}</span>
              </a>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href={`/fees/${student.id}`}>
                <CreditCard className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Fee Ledger
              </Link>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onExportPii}
              disabled={isExportingPii}
            >
              {isExportingPii ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              )}
              Export Data
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

function OverviewTab({ student }: { student: StudentProfile }) {
  const studentName = `${student.firstName} ${student.lastName}`;
  const activeEnrollment = getActiveEnrollment(student.enrollments);
  const ageYears = calculateAge(student.dob);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(18rem,0.75fr)]">
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <ProfileSectionTitle>Personal information</ProfileSectionTitle>
            <CardDescription>Complete demographic and admission identity recorded for {studentName}.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
              <DetailItem label="Full name" className="sm:col-span-2 lg:col-span-1">
                {studentName}
              </DetailItem>
              <DetailItem label="Date of birth">
                <div className="flex flex-wrap items-center gap-2">
                  <time className="numeric" dateTime={student.dob}>
                    {formatDate(student.dob)}
                  </time>
                  {ageYears !== null && (
                    <Badge variant="outline" className="numeric text-[11px]">
                      {ageYears} yrs
                    </Badge>
                  )}
                </div>
              </DetailItem>
              <DetailItem label="Gender">{formatEnumLabel(student.gender)}</DetailItem>
              <DetailItem label="Blood group">{formatEnumLabel(student.bloodGroup)}</DetailItem>
              <DetailItem label="Category">{student.category || 'Not provided'}</DetailItem>
              <DetailItem label="Nationality">{student.nationality || 'Not provided'}</DetailItem>
              <DetailItem label="Admission date">
                {student.admissionDate ? (
                  <time className="numeric" dateTime={student.admissionDate}>
                    {formatDate(student.admissionDate)}
                  </time>
                ) : (
                  'Not provided'
                )}
              </DetailItem>
              <DetailItem label="Previous school" className="sm:col-span-2">
                {student.previousSchool || 'Not provided'}
              </DetailItem>
              <DetailItem label="Aadhaar number" className="sm:col-span-2 lg:col-span-3">
                <span className="numeric font-medium tracking-wide">
                  {formatSensitiveIdentifier(student.aadharNumber)}
                </span>
              </DetailItem>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <ProfileSectionTitle>Contact, address &amp; emergency details</ProfileSectionTitle>
            <CardDescription>Direct contact channels, residential location, and emergency reach.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
              <DetailItem label="Email" className="lg:col-span-2">
                {student.email ? (
                  <ContactValue type="email" value={student.email} studentName={studentName} />
                ) : (
                  'Not provided'
                )}
              </DetailItem>
              <DetailItem label="Phone">
                {student.phone ? (
                  <ContactValue type="phone" value={student.phone} studentName={studentName} />
                ) : (
                  'Not provided'
                )}
              </DetailItem>
              <DetailItem label="Street / locality address" className="sm:col-span-2 lg:col-span-3">
                <span className="inline-flex items-start gap-2 whitespace-pre-line">
                  <MapPin
                    className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  {student.address || 'Not provided'}
                </span>
              </DetailItem>
              <DetailItem label="City">{student.city || 'Not provided'}</DetailItem>
              <DetailItem label="State">{student.state || 'Not provided'}</DetailItem>
              <DetailItem label="Pincode">
                <span className="numeric">{student.pincode || 'Not provided'}</span>
              </DetailItem>
              <DetailItem label="Emergency contact name" className="sm:col-span-2 lg:col-span-2">
                {student.emergencyContactName || 'Not provided'}
              </DetailItem>
              <DetailItem label="Emergency contact phone">
                {student.emergencyContactPhone ? (
                  <ContactValue
                    type="phone"
                    value={student.emergencyContactPhone}
                    studentName={`${studentName} emergency contact`}
                  />
                ) : (
                  'Not provided'
                )}
              </DetailItem>
            </dl>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-4">
        <Card>
          <CardHeader>
            <ProfileSectionTitle>Enrollment</ProfileSectionTitle>
            <CardDescription>Current academic placement and billing mode.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-y-5">
              <DetailItem label="Course">
                {student.course?.name ||
                  activeEnrollment?.batch?.course?.name ||
                  'Not assigned'}
              </DetailItem>
              <DetailItem label="Academic session">
                <span className="numeric">
                  {student.session?.name || activeEnrollment?.batch?.session?.name || 'Not assigned'}
                </span>
              </DetailItem>
              <DetailItem label="Active enrollment status">
                {activeEnrollment ? (
                  <StatusBadge status={activeEnrollment.status} />
                ) : (
                  'No active enrollment'
                )}
              </DetailItem>
              <DetailItem label="Active batch">
                {activeEnrollment?.batch?.name || 'No active batch'}
              </DetailItem>
              <DetailItem label="Payment type">{formatEnumLabel(student.paymentType)}</DetailItem>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <ProfileSectionTitle>Finance &amp; hostel</ProfileSectionTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-y-5 sm:grid-cols-2 lg:grid-cols-1">
              <DetailItem label="Fee discount">
                <span className="numeric font-semibold">{formatDecimal(student.discountPercent)}%</span>
              </DetailItem>
              <DetailItem label="Hosteler">{student.isHosteler ? 'Yes' : 'No'}</DetailItem>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <ProfileSectionTitle>Guardians</ProfileSectionTitle>
            <CardDescription>Primary and secondary family contacts.</CardDescription>
          </CardHeader>
          <CardContent>
            {student.guardians.length > 0 ? (
              <ul className="space-y-2.5">
                {student.guardians.map((guardian) => (
                  <li
                    key={guardian.id}
                    className="rounded-xl border border-border bg-muted/40 p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="break-words text-sm font-semibold text-foreground">
                        {guardian.name}
                        <span className="font-normal text-muted-foreground">
                          {' '}
                          · {guardian.relationship}
                        </span>
                      </p>
                      {guardian.isPrimary && (
                        <Badge variant="success" className="text-[11px]">
                          Primary
                        </Badge>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                      <a
                        href={`tel:${guardian.phone}`}
                        aria-label={`Call guardian ${guardian.name}`}
                        className="numeric inline-flex items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      >
                        <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                        {guardian.phone}
                      </a>
                      {guardian.email && (
                        <a
                          href={`mailto:${guardian.email}`}
                          className="inline-flex items-center gap-1.5 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                        >
                          <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                          {guardian.email}
                        </a>
                      )}
                      {guardian.occupation && (
                        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                          <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
                          {guardian.occupation}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                type="generic"
                title="No guardian information"
                description="Guardian details were not provided."
                className="py-6"
              />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function EnrollmentsTab({
  student,
  onTransferClick,
}: {
  student: StudentProfile;
  onTransferClick?: () => void;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <ProfileSectionTitle>Batch allocations</ProfileSectionTitle>
          <CardDescription>
            Current and historical batch enrollments for this student.
          </CardDescription>
        </div>
        {onTransferClick && student.status === 'ENROLLED' && (
          <Button
            size="sm"
            variant="outline"
            className="w-full gap-1.5 sm:w-auto"
            onClick={onTransferClick}
          >
            <ArrowRightLeft className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            Transfer batch
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {student.enrollments.length > 0 ? (
          <ul className="divide-y divide-border/80">
            {student.enrollments.map((enrollment) => (
              <li
                key={enrollment.id}
                className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="break-words text-sm font-semibold text-foreground">
                      {enrollment.batch?.name || 'No batch assigned'}
                    </p>
                    <StatusBadge status={enrollment.status} />
                  </div>
                  <p className="mt-1 break-words text-xs text-muted-foreground">
                    {enrollment.batch?.course?.name || 'Course not provided'}
                    {enrollment.batch?.course?.code ? ` · ${enrollment.batch.course.code}` : ''}
                  </p>
                  <p className="numeric mt-2 inline-flex items-center gap-2 text-xs text-muted-foreground">
                    <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                    Enrolled {formatDate(enrollment.enrolledAt)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            type="generic"
            title="No enrollments"
            description="Enrollment history is not available for this student."
            className="py-8"
          />
        )}
      </CardContent>
    </Card>
  );
}

function getExamChartData(history: StudentExamHistoryItem[], results: StudentExamResult[]) {
  if (history.length > 0) {
    return [...history]
      .sort((a, b) => new Date(a.examDate).getTime() - new Date(b.examDate).getTime())
      .map((exam) => ({
        name: exam.examName,
        percentage: exam.percentage,
      }));
  }

  const grouped = new Map<string, { name: string; totalObtained: number; totalMax: number }>();
  for (const result of results) {
    const current = grouped.get(result.examId) ?? {
      name: result.exam.name,
      totalObtained: 0,
      totalMax: 0,
    };
    current.totalObtained += result.isAbsent ? 0 : result.marksObtained;
    current.totalMax += result.subject.maxMarks;
    grouped.set(result.examId, current);
  }

  return Array.from(grouped.values()).map((exam) => ({
    name: exam.name,
    percentage: exam.totalMax > 0 ? Math.round((exam.totalObtained / exam.totalMax) * 1000) / 10 : 0,
  }));
}

function ExamChartTooltip({
  active,
  label,
  payload,
}: {
  active?: boolean;
  label?: string | number;
  payload?: ReadonlyArray<{ value?: number | string }>;
}) {
  if (!active || !payload?.length) return null;
  const score = Number(payload[0]?.value ?? 0);

  return (
    <div className="rounded-xl border border-border bg-popover/95 px-3.5 py-2.5 text-xs text-popover-foreground shadow-md backdrop-blur-sm">
      <p className="font-semibold text-foreground">{String(label ?? '')}</p>
      <p className="numeric mt-1 font-semibold text-primary">{score.toFixed(1)}% Score</p>
    </div>
  );
}

function ExamsTab({ student }: { student: StudentProfile }) {
  const { resolvedTheme, mounted } = useTheme();
  const isDark = mounted && resolvedTheme === 'dark';
  const [expandedExams, setExpandedExams] = useState<Set<string>>(() => new Set());
  const [downloadingExamId, setDownloadingExamId] = useState<string | null>(null);

  const history = student.examHistory ?? [];
  const hasAnyResults = history.length > 0 || student.examResults.length > 0;

  const summary: StudentPerformanceSummary = student.performanceSummary ?? {
    examsAttempted: history.length,
    examsPassed: history.filter((h) => h.passed).length,
    averagePercentage:
      history.length > 0
        ? Math.round((history.reduce((s, h) => s + h.percentage, 0) / history.length) * 10) / 10
        : 0,
    highestPercentage:
      history.length > 0 ? Math.max(...history.map((h) => h.percentage)) : null,
    latestPercentage: history[0]?.percentage ?? null,
  };

  const toggleExam = (examId: string) => {
    setExpandedExams((prev) => {
      const next = new Set(prev);
      if (next.has(examId)) {
        next.delete(examId);
      } else {
        next.add(examId);
      }
      return next;
    });
  };

  const handleDownloadReportCard = async (examId: string) => {
    try {
      setDownloadingExamId(examId);
      const res = await apiClient.get<{ downloadUrl?: string; url?: string }>(
        `/exams/${examId}/report-card/${student.id}`,
      );
      const targetUrl = res.data?.downloadUrl || res.data?.url;
      if (targetUrl) {
        window.open(targetUrl, '_blank', 'noopener,noreferrer');
      } else {
        toast.error('Report card download link is unavailable for this exam.');
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to download report card PDF.'));
    } finally {
      setDownloadingExamId(null);
    }
  };

  if (!hasAnyResults) {
    return (
      <Card>
        <CardContent>
          <EmptyState
            type="exams"
            title="No exam results yet"
            description="Exam performance, subject breakdowns, and downloadable report cards will appear here once marks are recorded."
            className="py-8"
          />
        </CardContent>
      </Card>
    );
  }

  const palette = isDark
    ? { emerald: '#14B8A6', grid: '#272B2F', tick: '#A8A29E' }
    : { emerald: '#0F766E', grid: '#E7E5E0', tick: '#64605A' };

  const chartData = getExamChartData(history, student.examResults);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Exams attempted
            </p>
            <p className="numeric mt-1 text-2xl font-bold text-foreground">
              {summary.examsAttempted}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Pass record
            </p>
            <p className="numeric mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {summary.examsPassed} / {summary.examsAttempted}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Average percentage
            </p>
            <p className="numeric mt-1 text-2xl font-bold text-foreground">
              {summary.averagePercentage.toFixed(1)}%
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Best performance
            </p>
            <p className="numeric mt-1 text-2xl font-bold text-primary">
              {summary.highestPercentage !== null ? `${summary.highestPercentage.toFixed(1)}%` : '--'}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <ProfileSectionTitle>Academic performance trajectory</ProfileSectionTitle>
          <CardDescription>Overall percentage progression across recorded assessments.</CardDescription>
        </CardHeader>
        <CardContent>
          {!mounted ? (
            <Skeleton className="h-64 w-full rounded-xl sm:h-72" />
          ) : (
            <div className="h-64 w-full min-w-0 sm:h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={chartData}
                  margin={{ left: 0, right: 12, top: 8, bottom: 8 }}
                >
                  <CartesianGrid vertical={false} strokeDasharray="3 3" stroke={palette.grid} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: palette.tick, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: palette.tick, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={36}
                  />
                  <Tooltip
                    content={(tooltipProps) => (
                      <ExamChartTooltip
                        active={tooltipProps.active}
                        label={tooltipProps.label}
                        payload={tooltipProps.payload as ReadonlyArray<{ value?: number | string }>}
                      />
                    )}
                  />
                  <Line
                    type="monotone"
                    dataKey="percentage"
                    stroke={palette.emerald}
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: palette.emerald, strokeWidth: 0 }}
                    activeDot={{ r: 6, fill: palette.emerald, strokeWidth: 0 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {history.length > 0 ? (
        <div className="space-y-3">
          {history.map((exam) => {
            const isExpanded = expandedExams.has(exam.examId) || history.length === 1;
            const isDownloading = downloadingExamId === exam.examId;
            return (
              <Card key={exam.examId} className="overflow-hidden">
                <CardContent className="p-0">
                  <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-foreground">
                          {exam.examName}
                        </h3>
                        <Badge variant={exam.passed ? 'success' : 'destructive'}>
                          {exam.passed ? 'Passed' : 'Needs Review'}
                        </Badge>
                        <Badge variant="outline" className="numeric font-semibold">
                          Grade {exam.grade}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span className="numeric inline-flex items-center gap-1">
                          <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                          {formatDate(exam.examDate)}
                        </span>
                        {exam.session?.name && (
                          <Badge variant="outline" className="numeric text-[11px]">
                            Session {exam.session.name}
                          </Badge>
                        )}
                        {exam.batch?.name && (
                          <span>
                            Batch: <strong className="font-medium text-foreground">{exam.batch.name}</strong>
                          </span>
                        )}
                        {exam.course?.name && (
                          <span>
                            Course: <strong className="font-medium text-foreground">{exam.course.name}</strong>
                          </span>
                        )}
                        {exam.room?.name && (
                          <span className="inline-flex items-center gap-1">
                            <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                            {exam.room.name}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="text-left sm:text-right">
                        <p className="numeric text-lg font-bold text-foreground">
                          {exam.totalObtained} / {exam.totalMaxMarks}
                        </p>
                        <p className="numeric text-xs font-medium text-primary">
                          {exam.percentage.toFixed(1)}%
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isDownloading}
                        onClick={() => handleDownloadReportCard(exam.examId)}
                      >
                        {isDownloading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Download className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                        )}
                        Report card
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => toggleExam(exam.examId)}
                        aria-expanded={isExpanded}
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="h-4 w-4" aria-hidden="true" />
                            Hide subjects
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-4 w-4" aria-hidden="true" />
                            Subjects ({exam.subjects.length})
                          </>
                        )}
                      </Button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-border/80 bg-muted/20 px-4 py-3">
                      <div className="overflow-x-auto">
                        <Table className="data-table">
                          <TableHeader>
                            <TableRow>
                              <TableHead>Subject</TableHead>
                              <TableHead className="text-right">Obtained</TableHead>
                              <TableHead className="text-right">Passing</TableHead>
                              <TableHead className="text-right">Max marks</TableHead>
                              <TableHead>Status</TableHead>
                              <TableHead>Remarks</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {exam.subjects.map((subj) => (
                              <TableRow key={subj.id}>
                                <TableCell className="font-medium text-foreground">
                                  {subj.subjectName}
                                </TableCell>
                                <TableCell className="numeric text-right font-semibold">
                                  {subj.isAbsent ? 'AB' : subj.marksObtained}
                                </TableCell>
                                <TableCell className="numeric text-right text-muted-foreground">
                                  {subj.passingMarks}
                                </TableCell>
                                <TableCell className="numeric text-right text-muted-foreground">
                                  {subj.maxMarks}
                                </TableCell>
                                <TableCell>
                                  {subj.isAbsent ? (
                                    <Badge variant="warning">Absent</Badge>
                                  ) : subj.passed ? (
                                    <Badge variant="success">Pass</Badge>
                                  ) : (
                                    <Badge variant="destructive">Fail</Badge>
                                  )}
                                </TableCell>
                                <TableCell className="max-w-[14rem] truncate text-xs text-muted-foreground">
                                  {subj.remarks || '—'}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card>
          <CardHeader>
            <ProfileSectionTitle>All exam results</ProfileSectionTitle>
          </CardHeader>
          <CardContent>
            <Table className="data-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Exam</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead className="text-right">Marks</TableHead>
                  <TableHead className="text-right">Max marks</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {student.examResults.map((result) => (
                  <TableRow key={result.id}>
                    <TableCell className="font-medium">{result.exam.name}</TableCell>
                    <TableCell>{result.subject.name}</TableCell>
                    <TableCell className="numeric text-right font-semibold">
                      {result.isAbsent ? 'AB' : result.marksObtained}
                    </TableCell>
                    <TableCell className="numeric text-right text-muted-foreground">
                      {result.subject.maxMarks}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function DocumentsTab({
  student,
  uploadDocType,
  setUploadDocType,
  fileInputRef,
  isUploading,
  onUploadInput,
  onUploadFile,
  onDownload,
}: {
  student: StudentProfile;
  uploadDocType: string;
  setUploadDocType: (value: string) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  isUploading: boolean;
  onUploadInput: (event: ChangeEvent<HTMLInputElement>) => void;
  onUploadFile: (file: File) => void;
  onDownload: (documentId: string, fileName: string) => void;
}) {
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (isUploading) return;
    const droppedFile = event.dataTransfer.files?.[0];
    if (droppedFile) {
      onUploadFile(droppedFile);
    }
  };

  return (
    <Card>
      <CardHeader className="gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <ProfileSectionTitle>Secure document vault</ProfileSectionTitle>
          <CardDescription>
            Encrypted R2 document storage with presigned download access.
          </CardDescription>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
          <Select value={uploadDocType} onValueChange={setUploadDocType}>
            <SelectTrigger aria-label="Document type" className="w-full sm:w-[200px]">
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
          <Button
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="w-full sm:w-auto"
          >
            {isUploading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="h-4 w-4" aria-hidden="true" />
            )}
            {isUploading ? 'Uploading…' : 'Upload document'}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={onUploadInput}
            accept="image/jpeg,image/png,image/webp,application/pdf"
          />
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {/* Drag-and-Drop / Click Upload Zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!isUploading) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={cn(
            'flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-[background-color,border-color] duration-150',
            isDragging
              ? 'border-primary bg-primary-subtle/50'
              : 'border-border bg-muted/30 hover:border-border-strong'
          )}
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-primary/20 bg-primary-subtle text-primary">
            {isUploading ? (
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <p className="text-sm font-medium text-foreground">
            {isUploading
              ? `Uploading ${uploadDocType} to secure vault…`
              : `Drop a file here or click Upload document (${uploadDocType})`}
          </p>
          <p className="text-xs text-muted-foreground">
            Supported formats: PDF, JPG, PNG, WEBP · Verified via R2 HeadObject check
          </p>
        </div>

        {/* Document Cards Grid */}
        {student.documents.length > 0 ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {student.documents.map((doc) => {
              const typeMeta = getFileTypeMeta(doc.fileName);
              const FileIcon = typeMeta.icon;
              return (
                <li
                  key={doc.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5 transition-colors hover:border-border-strong"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={cn(
                        'flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl border',
                        typeMeta.badgeTone
                      )}
                    >
                      <FileIcon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-sm font-medium text-foreground">
                          {doc.fileName}
                        </p>
                      </div>
                      <p className="numeric mt-1 text-xs text-muted-foreground">
                        {typeMeta.label} · {formatFileSize(doc.sizeBytes)} ·{' '}
                        {formatDate(doc.uploadedAt)}
                      </p>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onDownload(doc.id, doc.fileName)}
                    aria-label={`Download ${doc.fileName}`}
                    className="shrink-0"
                  >
                    <Download className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    Download
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            type="documents"
            title="No documents uploaded"
            description="Documents attached to this student will appear here."
            className="py-8"
          />
        )}
      </CardContent>
    </Card>
  );
}

function AuditTab({ student }: { student: StudentProfile }) {
  return (
    <Card>
      <CardHeader>
        <ProfileSectionTitle>Audit trail</ProfileSectionTitle>
        <CardDescription>Append-only activity recorded for this student profile.</CardDescription>
      </CardHeader>
      <CardContent>
        {student.auditHistory.length > 0 ? (
          <ol className="space-y-4">
            {student.auditHistory.map((audit) => (
              <li key={audit.id} className="relative border-l-2 border-primary/30 pl-4">
                <p className="break-words text-sm font-medium text-foreground">
                  {formatEnumLabel(audit.action)}
                  <span className="font-normal text-muted-foreground">
                    {' '}
                    by {audit.user?.email || 'System'}
                  </span>
                </p>
                <time
                  dateTime={audit.createdAt}
                  className="numeric mt-1 block text-xs text-muted-foreground"
                >
                  {formatDateTime(audit.createdAt)}
                </time>
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState
            type="generic"
            title="No audit activity"
            description="Profile activity will appear here when recorded."
            className="py-8"
          />
        )}
      </CardContent>
    </Card>
  );
}

function IssuedItemsTab({ student }: { student: StudentProfile }) {
  const categoryLabels = new Map<string, string>(
    Object.entries(INVENTORY_CATEGORY_LABELS),
  );
  const items = student.issuedInventory ?? [];

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <ProfileSectionTitle>Issued Inventory &amp; Materials</ProfileSectionTitle>
          <CardDescription>
            Study kits, books, uniforms, and supplies distributed to this student with live fee billing status.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={`/fees/${student.id}`}>Fee Ledger</Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/operations/inventory">Inventory Store</Link>
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {items.length > 0 ? (
          <Table aria-label="Student issued inventory">
            <TableHeader>
              <TableRow>
                <TableHead>Item &amp; SKU</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead>Issued Date</TableHead>
                <TableHead className="text-right">Billing</TableHead>
                <TableHead className="text-right">Fee Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((issuance) => (
                <TableRow key={issuance.id}>
                  <TableCell>
                    <div className="font-medium text-foreground">{issuance.item.name}</div>
                    <div className="numeric text-xs text-muted-foreground">
                      {issuance.item.sku}
                      {issuance.recipientNote ? ` · ${issuance.recipientNote}` : ''}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">
                      {categoryLabels.get(issuance.item.category) ?? issuance.item.category}
                    </Badge>
                  </TableCell>
                  <TableCell className="numeric text-right font-semibold text-foreground">
                    {issuance.quantity} {issuance.item.unit || 'pcs'}
                  </TableCell>
                  <TableCell className="numeric text-xs text-muted-foreground">
                    {formatDate(issuance.issuedAt)}
                  </TableCell>
                  <TableCell className="numeric text-right">
                    {issuance.isPaid && issuance.totalAmount > 0 ? (
                      <span className="font-semibold text-foreground">
                        {formatCurrencyFromPaise(issuance.totalAmount)}
                      </span>
                    ) : (
                      <Badge variant="success">Free</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {issuance.isPaid && issuance.feeInstallment ? (
                      <Link href={`/fees/${student.id}`}>
                        <StatusBadge status={issuance.feeInstallment.status} />
                      </Link>
                    ) : issuance.isPaid ? (
                      <Badge variant="warning">Billed</Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">No charge</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState
            type="inventory"
            title="No inventory items issued"
            description="Books, uniforms, and study kits issued from Inventory Store appear here automatically."
            action={{ label: 'Go to Inventory', href: '/operations/inventory' }}
            className="py-8"
          />
        )}
      </CardContent>
    </Card>
  );
}

export default function StudentProfilePage() {
  const params = useParams();
  const id = params.id as string;
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  const [isUploading, setIsUploading] = useState(false);
  const [isPhotoUploading, setIsPhotoUploading] = useState(false);
  const [isExportingPii, setIsExportingPii] = useState(false);
  const [uploadDocType, setUploadDocType] = useState('Aadhar Card');

  // Lifecycle Modals State
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [transferRemarks, setTransferRemarks] = useState('');
  const [isSubmittingTransfer, setIsSubmittingTransfer] = useState(false);

  const [selectedStatus, setSelectedStatus] = useState<string>('');
  const [statusRemarks, setStatusRemarks] = useState('');
  const [isSubmittingStatus, setIsSubmittingStatus] = useState(false);

  const { data: batchesData } = useQuery<{ data?: BatchOption[] } | BatchOption[]>({
    queryKey: ['operations-batches'],
    queryFn: async () => {
      const response = await apiClient.get('/operations/batches');
      return response.data;
    },
    enabled: isTransferModalOpen,
    staleTime: 5 * 60 * 1000,
  });
  const batches: BatchOption[] = Array.isArray(batchesData)
    ? batchesData
    : (batchesData?.data ?? []);

  const {
    data: student,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<StudentProfile>({
    queryKey: ['student', id],
    queryFn: async () => {
      const response = await apiClient.get<StudentProfile>(`/students/${id}`);
      return response.data;
    },
    enabled: Boolean(id),
  });

  const handleTransferSubmit = async () => {
    if (!selectedBatchId) {
      toast.error('Please select a target batch');
      return;
    }
    try {
      setIsSubmittingTransfer(true);
      await apiClient.post(`/students/${id}/transfer-batch`, {
        targetBatchId: selectedBatchId,
        remarks: transferRemarks.trim() || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['student', id] });
      toast.success('Student transferred to batch.');
      setIsTransferModalOpen(false);
      setSelectedBatchId('');
      setTransferRemarks('');
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Failed to transfer batch.'));
    } finally {
      setIsSubmittingTransfer(false);
    }
  };

  const handleStatusSubmit = async () => {
    if (!selectedStatus) {
      toast.error('Please select a status.');
      return;
    }
    try {
      setIsSubmittingStatus(true);
      await apiClient.patch(`/students/${id}/status`, {
        status: selectedStatus,
        remarks: statusRemarks.trim() || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['student', id] });
      toast.success('Student status updated.');
      setIsStatusModalOpen(false);
      setSelectedStatus('');
      setStatusRemarks('');
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Failed to update student status.'));
    } finally {
      setIsSubmittingStatus(false);
    }
  };

  const handleDownload = async (documentId: string, fileName: string) => {
    try {
      const response = await apiClient.get<{ downloadUrl: string }>(
        `/students/${id}/documents/${documentId}/download-url`,
      );
      const link = document.createElement('a');
      link.href = response.data.downloadUrl;
      link.setAttribute('download', fileName);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (downloadError) {
      console.error('Failed to download document', downloadError);
      toast.error(getApiErrorMessage(downloadError, 'Unable to download this document. Please try again.'));
    }
  };

  const uploadFileToVault = async (file: File) => {
    try {
      setIsUploading(true);
      const intentRes = await apiClient.post<{ uploadUrl: string; fileKey: string }>(
        `/students/${id}/documents/upload-intent`,
        {
          fileName: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
        }
      );

      const { uploadUrl, fileKey } = intentRes.data;

      const uploadRes = await fetch(uploadUrl, {
        method: 'PUT',
        body: file,
        headers: {
          'Content-Type': file.type,
        },
      });

      if (!uploadRes.ok) {
        throw new Error('Failed to upload file to storage');
      }

      await apiClient.post(`/students/${id}/documents/confirm`, {
        fileKey,
        documentType: uploadDocType,
      });

      await queryClient.invalidateQueries({ queryKey: ['student', id] });
      toast.success('Document uploaded.');
    } catch (uploadError) {
      console.error('Failed to upload document:', uploadError);
      toast.error(
        getApiErrorMessage(uploadError, 'Failed to upload document. Please check file format and size.')
      );
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleUploadInput = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void uploadFileToVault(file);
  };

  const handlePhotoUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      setIsPhotoUploading(true);
      const intentRes = await apiClient.post<{ uploadUrl: string; fileKey: string }>(
        `/students/${id}/photo/upload-intent`,
        {
          mimeType: file.type,
          sizeBytes: file.size,
        }
      );

      const { uploadUrl, fileKey } = intentRes.data;
      const uploadRes = await fetch(uploadUrl, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': file.type },
      });
      if (!uploadRes.ok) throw new Error('Failed to upload photo');

      await apiClient.patch(`/students/${id}`, { photoUrl: fileKey });
      await queryClient.invalidateQueries({ queryKey: ['student', id] });
      toast.success('Student photo updated.');
    } catch (photoError) {
      console.error('Failed to update student photo:', photoError);
      toast.error(getApiErrorMessage(photoError, 'Failed to update student photo.'));
    } finally {
      setIsPhotoUploading(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleExportPii = async () => {
    if (!student) return;
    try {
      setIsExportingPii(true);
      const res = await apiClient.get(`/privacy/export/${id}`);
      const blob = new Blob([JSON.stringify(res.data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `student-${student.enrollmentNumber}-dpdp-export.json`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success('Student data export downloaded.');
    } catch (exportErr) {
      console.error('Failed to export student PII:', exportErr);
      toast.error(getApiErrorMessage(exportErr, 'Unable to export student data.'));
    } finally {
      setIsExportingPii(false);
    }
  };

  if (isLoading) return <ProfileSkeleton />;

  if (isError || !student) {
    const status = extractApiErrorStatus(error);
    const title =
      status === 404
        ? 'Student not found'
        : status === 400
          ? 'Invalid student identifier'
          : 'Failed to load student';
    const description =
      status === 404
        ? 'The requested student does not exist in your branch.'
        : status === 400
          ? 'The student identifier is not valid.'
          : 'There was an error loading this student profile.';

    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
        <Link
          href="/students"
          className="inline-flex w-fit items-center gap-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to students
        </Link>
        <ErrorState title={title} description={description} onRetry={refetch} />
      </div>
    );
  }

  const studentName = `${student.firstName} ${student.lastName}`;
  const activeBatchId = student.enrollments.find((e) => e.status === 'ACTIVE')?.batch?.id;
  const activeBatchName = student.enrollments.find((e) => e.status === 'ACTIVE')?.batch?.name;

  return (
    <div className="page-enter mx-auto flex w-full max-w-7xl flex-col gap-6">
      <PageHeader
        title={studentName}
        description={`${student.enrollmentNumber} · ${formatEnumLabel(student.gender)}`}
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
                <BreadcrumbPage>{studentName}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
        actions={[
          {
            label: 'Transfer batch',
            variant: 'outline',
            icon: <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />,
            onClick: () => {
              setSelectedBatchId('');
              setTransferRemarks('');
              setIsTransferModalOpen(true);
            },
            disabled: student.status !== 'ENROLLED',
          },
          {
            label: 'Change status',
            variant: 'outline',
            icon: <ShieldAlert className="h-4 w-4" aria-hidden="true" />,
            onClick: () => {
              setSelectedStatus(student.status);
              setStatusRemarks('');
              setIsStatusModalOpen(true);
            },
          },
          {
            label: 'Edit student',
            href: `/students/${student.id}/edit`,
            variant: 'default',
            icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
          },
        ]}
      />

      <StudentSummary
        student={student}
        isPhotoUploading={isPhotoUploading}
        photoInputRef={photoInputRef}
        onPhotoUpload={handlePhotoUpload}
        isExportingPii={isExportingPii}
        onExportPii={handleExportPii}
      />

      <Tabs defaultValue="overview" className="w-full">
        <TabsList
          aria-label="Student profile sections"
          className="grid h-auto w-full grid-cols-2 gap-1 p-1 sm:grid-cols-6"
        >
          <TabsTrigger value="overview" className="gap-1.5 px-2 text-xs sm:px-3 sm:text-sm">
            <Activity className="h-4 w-4" aria-hidden="true" />
            Overview
          </TabsTrigger>
          <TabsTrigger value="enrollments" className="gap-1.5 px-2 text-xs sm:px-3 sm:text-sm">
            <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
            <span>Enrollments</span>
            <Badge variant="secondary" className="numeric px-1.5 py-0 text-[10px]">
              {student.enrollments.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="exams" className="gap-1.5 px-2 text-xs sm:px-3 sm:text-sm">
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
            <span>Exams</span>
            <Badge variant="secondary" className="numeric px-1.5 py-0 text-[10px]">
              {student.examHistory?.length ?? student.examResults.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="issued" className="gap-1.5 px-2 text-xs sm:px-3 sm:text-sm">
            <Package className="h-4 w-4" aria-hidden="true" />
            <span>Issued items</span>
            <Badge variant="secondary" className="numeric px-1.5 py-0 text-[10px]">
              {student.issuedInventory?.length ?? 0}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="documents" className="gap-1.5 px-2 text-xs sm:px-3 sm:text-sm">
            <FileText className="h-4 w-4" aria-hidden="true" />
            <span>Documents</span>
            <Badge variant="secondary" className="numeric px-1.5 py-0 text-[10px]">
              {student.documents.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger
            value="audit"
            className="gap-1.5 px-2 text-xs sm:px-3 sm:text-sm"
          >
            <History className="h-4 w-4" aria-hidden="true" />
            Audit log
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4">
          <OverviewTab student={student} />
        </TabsContent>
        <TabsContent value="enrollments" className="mt-4">
          <EnrollmentsTab
            student={student}
            onTransferClick={() => {
              setSelectedBatchId('');
              setTransferRemarks('');
              setIsTransferModalOpen(true);
            }}
          />
        </TabsContent>
        <TabsContent value="exams" className="mt-4">
          <ExamsTab student={student} />
        </TabsContent>
        <TabsContent value="issued" className="mt-4">
          <IssuedItemsTab student={student} />
        </TabsContent>
        <TabsContent value="documents" className="mt-4">
          <DocumentsTab
            student={student}
            uploadDocType={uploadDocType}
            setUploadDocType={setUploadDocType}
            fileInputRef={fileInputRef}
            isUploading={isUploading}
            onUploadInput={handleUploadInput}
            onUploadFile={(file) => void uploadFileToVault(file)}
            onDownload={handleDownload}
          />
        </TabsContent>
        <TabsContent value="audit" className="mt-4">
          <AuditTab student={student} />
        </TabsContent>
      </Tabs>

      {/* Transfer Batch Dialog */}
      <Dialog open={isTransferModalOpen} onOpenChange={setIsTransferModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowRightLeft className="h-5 w-5 text-primary" aria-hidden="true" />
              Transfer Batch
            </DialogTitle>
            <DialogDescription>
              Transfer student to an active batch in the current branch. Previous active enrollment
              will be marked as Transferred.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1 rounded-xl border border-border bg-muted/40 p-3">
              <Label className="text-[11px] uppercase tracking-wider text-muted-foreground">
                Current Active Batch
              </Label>
              <p className="text-sm font-semibold text-foreground">
                {activeBatchName || 'No active batch'}
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="target-batch">Select Target Batch</Label>
              <Select value={selectedBatchId} onValueChange={setSelectedBatchId}>
                <SelectTrigger id="target-batch" className="w-full">
                  <SelectValue placeholder="Choose a batch..." />
                </SelectTrigger>
                <SelectContent>
                  {batches
                    .filter((b) => b.id !== activeBatchId)
                    .map((batch) => (
                      <SelectItem key={batch.id} value={batch.id}>
                        {batch.name} {batch.course?.name ? `(${batch.course.name})` : ''}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="transfer-remarks">Remarks (Optional)</Label>
              <Input
                id="transfer-remarks"
                placeholder="Reason for transfer..."
                value={transferRemarks}
                onChange={(e) => setTransferRemarks(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsTransferModalOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleTransferSubmit}
              disabled={!selectedBatchId || isSubmittingTransfer}
              isLoading={isSubmittingTransfer}
            >
              {isSubmittingTransfer ? 'Transferring…' : 'Confirm Transfer'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Change Status Dialog */}
      <Dialog open={isStatusModalOpen} onOpenChange={setIsStatusModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-warning" aria-hidden="true" />
              Change Student Status
            </DialogTitle>
            <DialogDescription>
              Update the student lifecycle status. Invoices, installments, and payment records remain
              permanently preserved.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-[11px] uppercase tracking-wider text-muted-foreground">
                Current Status
              </Label>
              <div>
                <StatusBadge status={student.status} />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-status">New Status</Label>
              <Select value={selectedStatus} onValueChange={setSelectedStatus}>
                <SelectTrigger id="new-status" className="w-full">
                  <SelectValue placeholder="Select new status..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ENROLLED">Enrolled (Active)</SelectItem>
                  <SelectItem value="SUSPENDED">Suspended (Temporary halt)</SelectItem>
                  <SelectItem value="ALUMNI">Alumni (Completed course)</SelectItem>
                  <SelectItem value="WITHDRAWN">Withdrawn (Left institute)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1 rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
              <p className="font-semibold text-foreground">Lifecycle effects:</p>
              {selectedStatus === 'SUSPENDED' && (
                <p>• Halts automated fee reminders. Active enrollments and invoices remain preserved.</p>
              )}
              {selectedStatus === 'WITHDRAWN' && (
                <p>• Cascades active enrollments to Dropped. Halts automated fee reminders. Financial ledger remains intact.</p>
              )}
              {selectedStatus === 'ALUMNI' && (
                <p>• Cascades active enrollments to Completed. Preserves all academic and financial history.</p>
              )}
              {selectedStatus === 'ENROLLED' && (
                <p>• Restores active student status. Historical dropped/completed enrollments remain intact; use Transfer Batch to assign a class.</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="status-remarks">Remarks (Optional)</Label>
              <Input
                id="status-remarks"
                placeholder="Reason for status change..."
                value={statusRemarks}
                onChange={(e) => setStatusRemarks(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsStatusModalOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleStatusSubmit}
              disabled={!selectedStatus || selectedStatus === student.status || isSubmittingStatus}
              isLoading={isSubmittingStatus}
            >
              {isSubmittingStatus ? 'Updating…' : 'Update Status'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
