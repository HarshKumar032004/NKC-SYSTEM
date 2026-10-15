'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import {
  Activity,
  ArrowLeft,
  ArrowRightLeft,
  BarChart3,
  CalendarDays,
  Download,
  FileText,
  History,
  Mail,
  MapPin,
  Pencil,
  Phone,
  ShieldAlert,
  Upload,
  UserCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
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
import { formatDecimal } from '@/lib/formatters/decimal';
import { formatSensitiveIdentifier } from '@/lib/formatters/sensitive';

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
import { ErrorState } from '@/components/ui/state-patterns';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface StudentGuardian {
  id: string;
  name: string;
  relationship: string;
  phone: string;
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
  examId: string;
  exam: {
    name: string;
    examDate: string;
  };
  subject: {
    name: string;
    maxMarks: number;
  };
}

interface StudentAuditEntry {
  id: string;
  action: string;
  createdAt: string;
  user?: { email?: string | null } | null;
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
  photoUrl?: string | null;
  address?: string | null;
  email?: string | null;
  phone?: string | null;
  aadharNumber?: string | null;
  admissionDate?: string | null;
  previousSchool?: string | null;
  isHosteler: boolean;
  discountPercent: unknown;
  paymentType: string;
  guardians: StudentGuardian[];
  enrollments: StudentEnrollment[];
  documents: StudentDocument[];
  examResults: StudentExamResult[];
  auditHistory: StudentAuditEntry[];
}

function formatDate(value?: string | null) {
  if (!value) return 'Not provided';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not provided';
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function formatDateTime(value?: string | null) {
  if (!value) return 'Not provided';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not provided';
  return new Intl.DateTimeFormat(undefined, {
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
  return `${(value / 1024).toFixed(1)} KB`;
}

function getActiveEnrollment(enrollments: StudentEnrollment[]) {
  return enrollments.find((enrollment) => enrollment.status === 'ACTIVE');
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
    <div className={`min-w-0 ${className}`}>
      <dt className="text-xs font-medium uppercase tracking-wide text-content-subtle">{label}</dt>
      <dd className="mt-1 break-words text-sm text-foreground">{children}</dd>
    </div>
  );
}

function ProfileSectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-lg font-semibold leading-none tracking-tight text-foreground">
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
      className="inline-flex max-w-full items-start gap-2 break-words text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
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
      className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-4 sm:px-6 lg:px-8"
    >
      <div className="space-y-3">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Card aria-hidden="true">
        <CardContent className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center">
          <Skeleton className="h-20 w-20 shrink-0 rounded-full" />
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
      <Skeleton className="h-11 w-full" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
        <Card aria-hidden="true" className="h-72" />
        <Card aria-hidden="true" className="h-72" />
      </div>
    </div>
  );
}

function StudentSummary({ student }: { student: StudentProfile }) {
  const studentName = `${student.firstName} ${student.lastName}`;
  const activeEnrollment = getActiveEnrollment(student.enrollments);
  const activeBatch = activeEnrollment?.batch?.name;
  const hasUsablePhoto = Boolean(student.photoUrl && !student.photoUrl.includes('MASKED'));

  return (
    <section
      aria-label="Student summary"
      className="rounded-lg border border-border bg-surface shadow-sm"
    >
      <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:p-6">
        <Avatar className="h-20 w-20 shrink-0 rounded-xl border border-border sm:h-24 sm:w-24">
          {hasUsablePhoto ? (
            <AvatarImage src={student.photoUrl ?? undefined} alt={`${studentName} profile`} />
          ) : null}
          <AvatarFallback className="rounded-xl bg-primary-subtle text-primary">
            <UserCircle className="h-10 w-10" aria-hidden="true" />
          </AvatarFallback>
        </Avatar>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={student.status} />
            <Badge variant="outline">{formatEnumLabel(student.gender)}</Badge>
          </div>

          <dl className="mt-4 grid gap-4 sm:grid-cols-3">
            <DetailItem label="Enrollment number">
              <span className="font-medium">{student.enrollmentNumber}</span>
            </DetailItem>
            <DetailItem label="Active batch">
              {activeBatch ? (
                <Badge variant="outline">{activeBatch}</Badge>
              ) : (
                <span className="text-content-muted">No active batch</span>
              )}
            </DetailItem>
            <DetailItem label="Admission date">
              <time dateTime={student.admissionDate ?? undefined}>
                {formatDate(student.admissionDate)}
              </time>
            </DetailItem>
          </dl>
        </div>
      </div>
    </section>
  );
}

function OverviewTab({ student }: { student: StudentProfile }) {
  const studentName = `${student.firstName} ${student.lastName}`;
  const activeEnrollment = getActiveEnrollment(student.enrollments);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(18rem,0.75fr)]">
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <ProfileSectionTitle>Personal information</ProfileSectionTitle>
            <CardDescription>Core identity details recorded for this student.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
              <DetailItem label="Date of birth">
                <time dateTime={student.dob}>{formatDate(student.dob)}</time>
              </DetailItem>
              <DetailItem label="Gender">{formatEnumLabel(student.gender)}</DetailItem>
              <DetailItem label="Blood group">{formatEnumLabel(student.bloodGroup)}</DetailItem>
              <DetailItem label="Previous school">
                {student.previousSchool || 'Not provided'}
              </DetailItem>
              <DetailItem label="Address" className="sm:col-span-2">
                <span className="inline-flex items-start gap-2 whitespace-pre-line">
                  <MapPin
                    className="mt-0.5 h-4 w-4 shrink-0 text-content-subtle"
                    aria-hidden="true"
                  />
                  {student.address || 'Not provided'}
                </span>
              </DetailItem>
              <DetailItem label="Aadhaar number" className="sm:col-span-2">
                <span className="font-medium tracking-wide">
                  {formatSensitiveIdentifier(student.aadharNumber)}
                </span>
              </DetailItem>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <ProfileSectionTitle>Contact information</ProfileSectionTitle>
            <CardDescription>Use these details to contact {studentName}.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
              <DetailItem label="Email">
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
            </dl>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-4">
        <Card>
          <CardHeader>
            <ProfileSectionTitle>Enrollment</ProfileSectionTitle>
            <CardDescription>Current academic placement and admission context.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-y-5">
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
            <ProfileSectionTitle>Finance & hostel</ProfileSectionTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-y-5 sm:grid-cols-2 lg:grid-cols-1">
              <DetailItem label="Fee discount">
                {formatDecimal(student.discountPercent)}%
              </DetailItem>
              <DetailItem label="Hosteler">{student.isHosteler ? 'Yes' : 'No'}</DetailItem>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <ProfileSectionTitle>Guardians</ProfileSectionTitle>
            <CardDescription>Guardian contacts recorded during admission.</CardDescription>
          </CardHeader>
          <CardContent>
            {student.guardians.length > 0 ? (
              <ul className="space-y-3">
                {student.guardians.map((guardian) => (
                  <li
                    key={guardian.id}
                    className="rounded-md border border-border bg-surface-muted p-3"
                  >
                    <p className="break-words font-medium text-foreground">
                      {guardian.name}
                      <span className="font-normal text-content-muted">
                        {' '}
                        · {guardian.relationship}
                      </span>
                    </p>
                    <a
                      href={`tel:${guardian.phone}`}
                      aria-label={`Call guardian ${guardian.name}`}
                      className="mt-1 inline-flex items-center gap-2 text-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
                    >
                      <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                      {guardian.phone}
                    </a>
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

function EnrollmentsTab({ student, onTransferClick }: { student: StudentProfile; onTransferClick?: () => void }) {
  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <ProfileSectionTitle>Batch allocations</ProfileSectionTitle>
          <CardDescription>
            Current and past enrollments returned by the student profile.
          </CardDescription>
        </div>
        {onTransferClick && student.status === 'ENROLLED' && (
          <Button
            size="sm"
            variant="outline"
            className="w-full gap-1.5 sm:w-auto"
            onClick={onTransferClick}
          >
            <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Transfer batch
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {student.enrollments.length > 0 ? (
          <ul className="divide-y divide-border">
            {student.enrollments.map((enrollment) => (
              <li
                key={enrollment.id}
                className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="break-words font-medium text-foreground">
                      {enrollment.batch?.name || 'No batch assigned'}
                    </p>
                    <StatusBadge status={enrollment.status} />
                  </div>
                  <p className="mt-1 break-words text-sm text-content-muted">
                    {enrollment.batch?.course?.name || 'Course not provided'}
                    {enrollment.batch?.course?.code ? ` · ${enrollment.batch.course.code}` : ''}
                  </p>
                  <p className="mt-2 inline-flex items-center gap-2 text-xs text-content-subtle">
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

function getExamChartData(results: StudentExamResult[]) {
  const grouped = results.reduce<
    Record<string, { name: string; totalObtained: number; totalMax: number }>
  >((acc, result) => {
    const current = acc[result.examId] ?? { name: result.exam.name, totalObtained: 0, totalMax: 0 };
    current.totalObtained += result.marksObtained;
    current.totalMax += result.subject.maxMarks;
    acc[result.examId] = current;
    return acc;
  }, {});

  return Object.values(grouped).map((exam) => ({
    name: exam.name,
    percentage: exam.totalMax > 0 ? (exam.totalObtained / exam.totalMax) * 100 : 0,
  }));
}

function ExamsTab({ student }: { student: StudentProfile }) {
  if (student.examResults.length === 0) {
    return (
      <Card>
        <CardContent>
          <EmptyState
            type="exams"
            title="No exam results"
            description="Exam performance will appear here once results are recorded."
            className="py-8"
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <ProfileSectionTitle>Exam performance</ProfileSectionTitle>
          <CardDescription>Percentage score across recorded exams.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-64 min-w-0 w-full sm:h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={getExamChartData(student.examResults)}
                margin={{ left: 0, right: 12, top: 8, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} tickLine={false} width={32} />
                <Tooltip
                  formatter={(value: unknown) => [`${Number(value ?? 0).toFixed(2)}%`, 'Score']}
                />
                <Line
                  type="monotone"
                  dataKey="percentage"
                  stroke="hsl(var(--primary))"
                  strokeWidth={2}
                  activeDot={{ r: 6 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <ProfileSectionTitle>All exam results</ProfileSectionTitle>
        </CardHeader>
        <CardContent>
          <div className="hidden overflow-x-auto sm:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Exam</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Marks</TableHead>
                  <TableHead>Max marks</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {student.examResults.map((result) => (
                  <TableRow key={result.id}>
                    <TableCell className="font-medium">{result.exam.name}</TableCell>
                    <TableCell>{result.subject.name}</TableCell>
                    <TableCell>{result.marksObtained}</TableCell>
                    <TableCell>{result.subject.maxMarks}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="space-y-2 sm:hidden">
            {student.examResults.map((result) => (
              <li key={result.id} className="rounded-md border border-border bg-surface-muted p-3">
                <p className="break-words font-medium text-foreground">{result.exam.name}</p>
                <p className="mt-1 break-words text-sm text-content-muted">{result.subject.name}</p>
                <p className="mt-2 text-xs text-content-subtle">
                  Score: {result.marksObtained} / {result.subject.maxMarks}
                </p>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

function DocumentsTab({
  student,
  uploadDocType,
  setUploadDocType,
  fileInputRef,
  isUploading,
  onUpload,
  onDownload,
}: {
  student: StudentProfile;
  uploadDocType: string;
  setUploadDocType: (value: string) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  isUploading: boolean;
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void;
  onDownload: (documentId: string, fileName: string) => void;
}) {
  return (
    <Card>
      <CardHeader className="gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <ProfileSectionTitle>Secure document vault</ProfileSectionTitle>
          <CardDescription>
            Identity and academic records already attached to this profile.
          </CardDescription>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
          <Select value={uploadDocType} onValueChange={setUploadDocType}>
            <SelectTrigger aria-label="Document type" className="w-full sm:w-[190px]">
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
            <Upload className="h-4 w-4" aria-hidden="true" />
            {isUploading ? 'Uploading…' : 'Upload document'}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={onUpload}
            accept="image/jpeg,image/png,image/webp,application/pdf"
          />
        </div>
      </CardHeader>
      <CardContent>
        {student.documents.length > 0 ? (
          <ul className="space-y-2">
            {student.documents.map((document) => (
              <li
                key={document.id}
                className="flex flex-col gap-3 rounded-md border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <FileText className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium text-foreground">
                      {document.fileName}
                    </p>
                    <p className="mt-1 text-xs text-content-muted">
                      {formatFileSize(document.sizeBytes)} · {formatDate(document.uploadedAt)}
                    </p>
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onDownload(document.id, document.fileName)}
                  aria-label={`Download ${document.fileName}`}
                  className="w-full shrink-0 sm:w-auto"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download
                </Button>
              </li>
            ))}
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
                  <span className="font-normal text-content-muted">
                    {' '}
                    by {audit.user?.email || 'System'}
                  </span>
                </p>
                <time dateTime={audit.createdAt} className="mt-1 block text-xs text-content-muted">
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

export default function StudentProfilePage() {
  const params = useParams();
  const id = params.id as string;
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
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

  // Available batches in the active branch
  const { data: batchesData } = useQuery<{ data?: any[]; [key: string]: any }>({
    queryKey: ['operations-batches'],
    queryFn: async () => {
      const response = await apiClient.get('/operations/batches');
      return response.data;
    },
    enabled: isTransferModalOpen,
  });
  const batches = Array.isArray(batchesData) ? batchesData : (batchesData?.data || []);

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
      toast.success('Student transferred to batch successfully.');
      setIsTransferModalOpen(false);
      setSelectedBatchId('');
      setTransferRemarks('');
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Failed to transfer batch';
      toast.error(typeof msg === 'string' ? msg : msg[0]);
    } finally {
      setIsSubmittingTransfer(false);
    }
  };

  const handleStatusSubmit = async () => {
    if (!selectedStatus) {
      toast.error('Please select a status');
      return;
    }
    try {
      setIsSubmittingStatus(true);
      await apiClient.patch(`/students/${id}/status`, {
        status: selectedStatus,
        remarks: statusRemarks.trim() || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['student', id] });
      toast.success('Student status updated successfully.');
      setIsStatusModalOpen(false);
      setSelectedStatus('');
      setStatusRemarks('');
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Failed to update student status';
      toast.error(typeof msg === 'string' ? msg : msg[0]);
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
      toast.error('Unable to download this document. Please try again.');
    }
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      setIsUploading(true);
      // Request upload intent
      const intentRes = await apiClient.post<{ uploadUrl: string; fileKey: string }>(`/students/${id}/documents/upload-intent`, {
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
      });

      const { uploadUrl, fileKey } = intentRes.data;

      // Direct PUT to R2 securely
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

      // Confirm upload with backend
      await apiClient.post(`/students/${id}/documents/confirm`, {
        fileKey,
        documentType: uploadDocType,
      });

      await queryClient.invalidateQueries({ queryKey: ['student', id] });
      toast.success('Document uploaded successfully.');
    } catch (uploadError) {
      console.error('Failed to upload document:', uploadError);
      toast.error('Failed to upload document. Please ensure it is a valid format and size.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  if (isLoading) return <ProfileSkeleton />;

  if (isError || !student) {
    const status = isAxiosError(error) ? error.response?.status : undefined;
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
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-4 sm:px-6 lg:px-8">
        <Link
          href="/students"
          className="inline-flex w-fit items-center gap-2 text-sm text-content-muted underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to students
        </Link>
        <ErrorState title={title} description={description} onRetry={refetch} />
      </div>
    );
  }

  const studentName = `${student.firstName} ${student.lastName}`;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-4 sm:px-6 lg:px-8">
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

      <StudentSummary student={student} />

      <Tabs defaultValue="overview" className="w-full">
        <TabsList
          aria-label="Student profile sections"
          className="grid h-auto w-full grid-cols-2 gap-1 p-1 sm:grid-cols-5"
        >
          <TabsTrigger value="overview" className="gap-1.5 px-2 text-xs sm:px-3 sm:text-sm">
            <UserCircle className="h-4 w-4" aria-hidden="true" />
            Overview
          </TabsTrigger>
          <TabsTrigger value="enrollments" className="gap-1.5 px-2 text-xs sm:px-3 sm:text-sm">
            <Activity className="h-4 w-4" aria-hidden="true" />
            Enrollments
          </TabsTrigger>
          <TabsTrigger value="exams" className="gap-1.5 px-2 text-xs sm:px-3 sm:text-sm">
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
            Exams
          </TabsTrigger>
          <TabsTrigger value="documents" className="gap-1.5 px-2 text-xs sm:px-3 sm:text-sm">
            <FileText className="h-4 w-4" aria-hidden="true" />
            Documents
          </TabsTrigger>
          <TabsTrigger
            value="audit"
            className="col-span-2 gap-1.5 px-2 text-xs sm:col-span-1 sm:px-3 sm:text-sm"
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
        <TabsContent value="documents" className="mt-4">
          <DocumentsTab
            student={student}
            uploadDocType={uploadDocType}
            setUploadDocType={setUploadDocType}
            fileInputRef={fileInputRef}
            isUploading={isUploading}
            onUpload={handleUpload}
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
              <ArrowRightLeft className="h-5 w-5 text-primary" />
              Transfer Batch
            </DialogTitle>
            <DialogDescription>
              Transfer student to an active batch in the current branch. Previous active enrollment will be marked as Transferred.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <Label className="text-xs text-content-muted">Current Active Batch</Label>
              <p className="font-medium text-sm text-foreground">
                {student.enrollments.find((e) => e.status === 'ACTIVE')?.batch?.name || 'No active batch'}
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
                    .filter((b: any) => b.id !== student.enrollments.find((e) => e.status === 'ACTIVE')?.batch?.id)
                    .map((batch: any) => (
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
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="ghost" onClick={() => setIsTransferModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleTransferSubmit} disabled={!selectedBatchId || isSubmittingTransfer}>
              {isSubmittingTransfer ? 'Transferring...' : 'Confirm Transfer'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Change Status Dialog */}
      <Dialog open={isStatusModalOpen} onOpenChange={setIsStatusModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-warning" />
              Change Student Status
            </DialogTitle>
            <DialogDescription>
              Update the student lifecycle status. Invoices, installments, and payment records remain permanently preserved.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <Label className="text-xs text-content-muted">Current Status</Label>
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
            <div className="rounded-md border border-border bg-muted/40 p-3 text-xs text-content-muted space-y-1">
              <p className="font-medium text-foreground">Lifecycle effects:</p>
              {selectedStatus === 'SUSPENDED' && (
                <p>• Halts automated fee reminders. Active enrollments and invoices remain completely preserved.</p>
              )}
              {selectedStatus === 'WITHDRAWN' && (
                <p>• Cascades active enrollments to Dropped. Halts automated fee reminders. Invoices and payment ledger remain intact.</p>
              )}
              {selectedStatus === 'ALUMNI' && (
                <p>• Cascades active enrollments to Completed. Preserves all academic and financial history.</p>
              )}
              {selectedStatus === 'ENROLLED' && (
                <p>• Restores active student status. Note: historical dropped/completed enrollments are preserved; use Transfer Batch to allocate a class.</p>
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
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="ghost" onClick={() => setIsStatusModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleStatusSubmit} disabled={!selectedStatus || selectedStatus === student.status || isSubmittingStatus}>
              {isSubmittingStatus ? 'Updating...' : 'Update Status'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
