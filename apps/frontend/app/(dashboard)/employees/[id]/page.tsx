'use client';

import { use, useRef, useState, type ChangeEvent } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Building2,
  Camera,
  CreditCard,
  Download,
  FileText,
  IndianRupee,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  EMPLOYEE_CATEGORY_LABELS,
  EMPLOYEE_DOCUMENT_TYPES,
  EMPLOYEE_DOCUMENT_TYPE_LABELS,
  EMPLOYEE_STATUS_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  PAYMENT_FREQUENCY_LABELS,
  type EmployeeCategory,
  type EmployeeDocumentType,
  type EmployeeStatus,
  type EmploymentType,
  type PaymentFrequency,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAuthStore } from '@/store/auth-store';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { uploadEmployeeFileToR2 } from '@/components/employees/employee-form';

interface EmployeeDetail {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  category: EmployeeCategory;
  designation: string | null;
  department: string | null;
  photoUrl: string | null;
  dob: string | null;
  gender: string | null;
  bloodGroup: string | null;
  phone: string;
  alternatePhone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  joiningDate: string;
  employmentType: EmploymentType;
  shiftTiming: string | null;
  baseSalary: number;
  hourlyRate: number;
  paymentFrequency: PaymentFrequency;
  bankName: string | null;
  bankAccountNo: string | null;
  ifscCode: string | null;
  upiId: string | null;
  panNumber: string | null;
  govIdType: string | null;
  govIdLast4: string | null;
  status: EmployeeStatus;
  notes: string | null;
  staffGroup: 'TEACHING' | 'NON_TEACHING';
  teacherProfileId: string | null;
  teacherProfile?: {
    id: string;
    specialization: string | null;
    qualification: string | null;
    teacherSubjects: Array<{ subject: { id: string; name: string } }>;
  } | null;
  documents: Array<{
    id: string;
    title: string;
    docType: EmployeeDocumentType;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    uploadedAt: string;
  }>;
  payrollRecords: Array<{
    id: string;
    month: number;
    year: number;
    amountPaid: number;
    bonus: number;
    deductions: number;
    status: string;
    paymentDate: string | null;
  }>;
}

const CATEGORY_LABELS = new Map<string, string>(Object.entries(EMPLOYEE_CATEGORY_LABELS));
const STATUS_LABELS = new Map<string, string>(Object.entries(EMPLOYEE_STATUS_LABELS));
const DOC_TYPE_LABELS = new Map<string, string>(Object.entries(EMPLOYEE_DOCUMENT_TYPE_LABELS));
const EMPLOYMENT_LABELS = new Map<string, string>(Object.entries(EMPLOYMENT_TYPE_LABELS));
const PAY_FREQ_LABELS = new Map<string, string>(Object.entries(PAYMENT_FREQUENCY_LABELS));

const MONTH_LABELS = new Map<number, string>([
  [1, 'Jan'],
  [2, 'Feb'],
  [3, 'Mar'],
  [4, 'Apr'],
  [5, 'May'],
  [6, 'Jun'],
  [7, 'Jul'],
  [8, 'Aug'],
  [9, 'Sep'],
  [10, 'Oct'],
  [11, 'Nov'],
  [12, 'Dec'],
]);

function formatBloodGroupLabel(bg?: string | null): string {
  if (!bg) return 'Not set';
  return bg.replace('_POS', '+').replace('_NEG', '-');
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function EmployeeProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const queryClient = useQueryClient();
  const userRole = useAuthStore((s) => s.user?.role);
  const canEdit =
    userRole === 'SUPER_ADMIN' || userRole === 'BRANCH_ADMIN' || userRole === 'ACCOUNTANT';

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);
  const [docType, setDocType] = useState<EmployeeDocumentType>('ID_PROOF');
  const [docTitle, setDocTitle] = useState('');

  const { data: employee, isLoading, isError, refetch } = useQuery<EmployeeDetail>({
    queryKey: ['employee', id],
    queryFn: async () => {
      const { data } = await apiClient.get<EmployeeDetail>(`/employees/${id}`);
      return data;
    },
    enabled: Boolean(id),
  });

  const deleteDocMutation = useMutation({
    mutationFn: async (docId: string) => {
      await apiClient.delete(`/employees/${id}/documents/${docId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employee', id] });
      toast.success('Document removed.');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to delete document.'));
    },
  });

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsUploadingPhoto(true);
      await uploadEmployeeFileToR2(id, file, 'PHOTO');
      await queryClient.invalidateQueries({ queryKey: ['employee', id] });
      await queryClient.invalidateQueries({ queryKey: ['employees'] });
      toast.success('Profile photo uploaded.');
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Failed to upload profile photo.'));
    } finally {
      setIsUploadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleDocUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsUploadingDoc(true);
      await uploadEmployeeFileToR2(id, file, 'DOCUMENT', {
        docType,
        title: docTitle.trim() || DOC_TYPE_LABELS.get(docType) || file.name,
      });
      setDocTitle('');
      await queryClient.invalidateQueries({ queryKey: ['employee', id] });
      toast.success('Document uploaded to employee vault.');
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Failed to upload document.'));
    } finally {
      setIsUploadingDoc(false);
      if (docInputRef.current) docInputRef.current.value = '';
    }
  };

  const handleDownloadDocument = async (docId: string) => {
    try {
      const { data } = await apiClient.get<{ downloadUrl: string }>(
        `/employees/${id}/documents/${docId}/download`,
      );
      window.open(data.downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Failed to generate download link.'));
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    );
  }

  if (isError || !employee) {
    return (
      <EmptyState
        type={isError ? 'error' : 'staff'}
        title="Employee not found"
        description="Unable to load employee profile details."
        retry={refetch}
        action={{ label: 'Back to Directory', href: '/employees' }}
      />
    );
  }

  const initials = `${employee.firstName.charAt(0)}${employee.lastName.charAt(0)}`.toUpperCase();
  const fullAddress = [employee.address, employee.city, employee.state, employee.pincode]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${employee.firstName} ${employee.lastName}`}
        description={`${employee.employeeCode} • ${CATEGORY_LABELS.get(employee.category) ?? employee.category}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/employees">
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Directory
            </Link>
          </Button>
          {employee.teacherProfileId ? (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/hr/${employee.teacherProfileId}`}>
                <UserCheck className="mr-1.5 h-4 w-4" />
                Academic HR Profile
              </Link>
            </Button>
          ) : null}
          {canEdit ? (
            <Button size="sm" asChild>
              <Link href={`/employees/${employee.id}/edit`}>
                <Pencil className="mr-1.5 h-4 w-4" />
                Edit Employee
              </Link>
            </Button>
          ) : null}
        </div>
      </PageHeader>

      {/* Profile Header Banner */}
      <Card>
        <CardContent className="flex flex-col gap-6 pt-6 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="relative w-fit">
              <Avatar className="h-20 w-20 border border-border">
                {employee.photoUrl ? (
                  <AvatarImage
                    src={employee.photoUrl}
                    alt={`${employee.firstName} ${employee.lastName}`}
                  />
                ) : null}
                <AvatarFallback className="text-xl font-bold">{initials}</AvatarFallback>
              </Avatar>
              {canEdit ? (
                <>
                  <Button
                    type="button"
                    size="icon"
                    variant="secondary"
                    className="absolute -bottom-1 -right-1 h-7 w-7 rounded-full border border-border shadow-xs"
                    onClick={() => photoInputRef.current?.click()}
                    disabled={isUploadingPhoto}
                    title="Update profile photo"
                  >
                    {isUploadingPhoto ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Camera className="h-3.5 w-3.5" />
                    )}
                  </Button>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={handlePhotoUpload}
                  />
                </>
              ) : null}
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="font-mono">
                  {employee.employeeCode}
                </Badge>
                <Badge variant={employee.staffGroup === 'TEACHING' ? 'info' : 'secondary'}>
                  {employee.staffGroup === 'TEACHING' ? 'Teaching & Academic' : 'Office & Support'}
                </Badge>
                <Badge variant={employee.status === 'ACTIVE' ? 'success' : 'secondary'}>
                  {STATUS_LABELS.get(employee.status) ?? employee.status}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 text-foreground">
                  <Phone className="h-3.5 w-3.5 text-primary" />
                  {employee.phone}
                </span>
                {employee.email ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 text-primary" />
                    {employee.email}
                  </span>
                ) : null}
                {employee.designation ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Building2 className="h-3.5 w-3.5 text-primary" />
                    {employee.designation}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-6 rounded-xl border border-border bg-muted/30 px-5 py-3">
            <div>
              <p className="text-xs text-muted-foreground">Monthly Base Salary</p>
              <p className="text-lg font-bold tabular-nums text-foreground">
                {formatCurrencyFromPaise(employee.baseSalary)}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Joined</p>
              <p className="text-sm font-semibold tabular-nums text-foreground">
                {format(new Date(employee.joiningDate), 'dd MMM yyyy')}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Tabs */}
      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview">Profile &amp; Bank Details</TabsTrigger>
          <TabsTrigger value="documents">
            Documents Vault ({employee.documents.length})
          </TabsTrigger>
          <TabsTrigger value="payroll">
            Payroll History ({employee.payrollRecords.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Personal &amp; Address Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex justify-between gap-4 border-b border-border/60 pb-2">
                <span className="text-muted-foreground">Employment Type</span>
                <span className="font-medium">
                  {EMPLOYMENT_LABELS.get(employee.employmentType) ?? employee.employmentType}
                </span>
              </div>
              <div className="flex justify-between gap-4 border-b border-border/60 pb-2">
                <span className="text-muted-foreground">Department / Shift</span>
                <span className="font-medium">
                  {[employee.department, employee.shiftTiming].filter(Boolean).join(' • ') || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-4 border-b border-border/60 pb-2">
                <span className="text-muted-foreground">Date of Birth / Blood Group</span>
                <span className="font-medium">
                  {employee.dob ? format(new Date(employee.dob), 'dd MMM yyyy') : 'Not set'} •{' '}
                  {formatBloodGroupLabel(employee.bloodGroup)}
                </span>
              </div>
              <div className="flex justify-between gap-4 border-b border-border/60 pb-2">
                <span className="text-muted-foreground">Emergency Contact</span>
                <span className="font-medium">
                  {[employee.emergencyContactName, employee.emergencyContactPhone]
                    .filter(Boolean)
                    .join(' • ') || '—'}
                </span>
              </div>
              <div className="space-y-1 pt-1">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <MapPin className="h-3.5 w-3.5" /> Residential Address
                </span>
                <p className="font-medium text-foreground">{fullAddress || 'Not provided'}</p>
              </div>
              {employee.notes ? (
                <div className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
                  {employee.notes}
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <CreditCard className="h-4 w-4 text-primary" />
                Compensation, Bank &amp; ID Verification
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex justify-between gap-4 border-b border-border/60 pb-2">
                <span className="text-muted-foreground">Payment Frequency</span>
                <span className="font-medium">
                  {PAY_FREQ_LABELS.get(employee.paymentFrequency) ?? employee.paymentFrequency}
                </span>
              </div>
              <div className="flex justify-between gap-4 border-b border-border/60 pb-2">
                <span className="text-muted-foreground">Hourly Rate</span>
                <span className="font-medium tabular-nums">
                  {employee.hourlyRate > 0
                    ? `${formatCurrencyFromPaise(employee.hourlyRate)} / hr`
                    : 'Fixed monthly'}
                </span>
              </div>
              <div className="flex justify-between gap-4 border-b border-border/60 pb-2">
                <span className="text-muted-foreground">Bank Account</span>
                <span className="font-medium">
                  {[employee.bankName, employee.bankAccountNo].filter(Boolean).join(' • ') || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-4 border-b border-border/60 pb-2">
                <span className="text-muted-foreground">IFSC / UPI</span>
                <span className="font-mono text-xs font-medium">
                  {[employee.ifscCode, employee.upiId].filter(Boolean).join(' • ') || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-4 border-b border-border/60 pb-2">
                <span className="text-muted-foreground">PAN Number</span>
                <span className="font-mono text-xs font-medium">{employee.panNumber || '—'}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="flex items-center gap-1 text-muted-foreground">
                  <ShieldCheck className="h-3.5 w-3.5" /> Gov ID
                </span>
                <span className="font-medium">
                  {employee.govIdType
                    ? `${employee.govIdType}${employee.govIdLast4 ? ` (****${employee.govIdLast4})` : ''}`
                    : 'Not verified'}
                </span>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="documents" className="space-y-4">
          {canEdit ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Upload Employee Document</CardTitle>
                <CardDescription>
                  Upload ID proofs, appointment letters, police verification, or resumes (PDF/Image up to 10 MB).
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="space-y-1.5 sm:w-56">
                  <Label htmlFor="doc-type-select">Document Type</Label>
                  <Select
                    value={docType}
                    onValueChange={(v) => setDocType(v as EmployeeDocumentType)}
                  >
                    <SelectTrigger id="doc-type-select">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {EMPLOYEE_DOCUMENT_TYPES.map((dt) => (
                        <SelectItem key={dt} value={dt}>
                          {DOC_TYPE_LABELS.get(dt) ?? dt}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex-1 space-y-1.5">
                  <Label htmlFor="doc-title-input">Document Title</Label>
                  <Input
                    id="doc-title-input"
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder="e.g. Aadhaar Front/Back or Police Verification"
                  />
                </div>
                <div>
                  <input
                    ref={docInputRef}
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    onChange={handleDocUpload}
                    className="hidden"
                  />
                  <Button
                    type="button"
                    onClick={() => docInputRef.current?.click()}
                    disabled={isUploadingDoc}
                  >
                    {isUploadingDoc ? (
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    ) : (
                      <Upload className="mr-1.5 h-4 w-4" />
                    )}
                    Upload File
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardContent className="p-0">
              {employee.documents.length === 0 ? (
                <EmptyState
                  title="No documents uploaded yet"
                  description="Verification files uploaded here are encrypted at rest in Cloudflare R2."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Title</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>File</TableHead>
                      <TableHead>Size</TableHead>
                      <TableHead>Uploaded</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {employee.documents.map((doc) => (
                      <TableRow key={doc.id}>
                        <TableCell className="font-medium">
                          <span className="inline-flex items-center gap-1.5">
                            <FileText className="h-4 w-4 text-primary" />
                            {doc.title}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">
                            {DOC_TYPE_LABELS.get(doc.docType) ?? doc.docType}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {doc.fileName}
                        </TableCell>
                        <TableCell className="text-xs tabular-nums">
                          {formatFileSize(doc.sizeBytes)}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {format(new Date(doc.uploadedAt), 'dd MMM yyyy')}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleDownloadDocument(doc.id)}
                              title="Download document"
                            >
                              <Download className="h-4 w-4" />
                            </Button>
                            {canEdit ? (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => deleteDocMutation.mutate(doc.id)}
                                disabled={deleteDocMutation.isPending}
                                title="Delete document"
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="payroll">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <IndianRupee className="h-4 w-4 text-primary" />
                  Synced Payroll Ledger
                </CardTitle>
                <CardDescription>
                  Salary runs generated under HR Payroll automatically appear here.
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" asChild>
                <Link href="/hr/payroll">Open Payroll Runs</Link>
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {employee.payrollRecords.length === 0 ? (
                <EmptyState
                  title="No payroll entries generated yet"
                  description="Run monthly payroll under HR & Payroll to generate salary slips for this employee."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Period</TableHead>
                      <TableHead className="text-right">Base Amount</TableHead>
                      <TableHead className="text-right">Bonus</TableHead>
                      <TableHead className="text-right">Deductions</TableHead>
                      <TableHead className="text-right">Net Pay</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {employee.payrollRecords.map((rec) => {
                      const net = Math.max(0, rec.amountPaid + rec.bonus - rec.deductions);
                      return (
                        <TableRow key={rec.id}>
                          <TableCell className="font-medium">
                            {MONTH_LABELS.get(rec.month) ?? rec.month} {rec.year}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatCurrencyFromPaise(rec.amountPaid)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-primary">
                            +{formatCurrencyFromPaise(rec.bonus)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-destructive">
                            -{formatCurrencyFromPaise(rec.deductions)}
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">
                            {formatCurrencyFromPaise(net)}
                          </TableCell>
                          <TableCell>
                            <Badge variant={rec.status === 'PAID' ? 'success' : 'pending'}>
                              {rec.status}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
