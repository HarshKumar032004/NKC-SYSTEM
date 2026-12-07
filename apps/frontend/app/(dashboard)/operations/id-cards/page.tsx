'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarRange,
  Camera,
  CheckSquare,
  Download,
  Eye,
  GraduationCap,
  IdCard,
  Layers,
  Loader2,
  Package,
  QrCode,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
import { useCourses } from '@/lib/hooks/use-courses';
import { useAuthStore } from '@/store/auth-store';
import { StudentSearchCombobox } from '@/components/operations/entity-combobox';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState } from '@/components/ui/empty-state';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TableSkeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const BLOOD_GROUP_LABELS = new Map<string, string>([
  ['A_POS', 'A+'],
  ['A_NEG', 'A-'],
  ['A_POSITIVE', 'A+'],
  ['A_NEGATIVE', 'A-'],
  ['B_POS', 'B+'],
  ['B_NEG', 'B-'],
  ['B_POSITIVE', 'B+'],
  ['B_NEGATIVE', 'B-'],
  ['AB_POS', 'AB+'],
  ['AB_NEG', 'AB-'],
  ['AB_POSITIVE', 'AB+'],
  ['AB_NEGATIVE', 'AB-'],
  ['O_POS', 'O+'],
  ['O_NEG', 'O-'],
  ['O_POSITIVE', 'O+'],
  ['O_NEGATIVE', 'O-'],
]);

function formatBloodGroup(value?: string | null): string {
  if (!value) return 'N/A';
  return BLOOD_GROUP_LABELS.get(value) ?? value;
}

function formatShortDate(value?: string | null): string {
  if (!value) return 'N/A';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

interface BranchMeta {
  id: string;
  name: string;
  code: string;
  address?: string | null;
  contactPhone?: string | null;
  email?: string | null;
  city?: string | null;
}

interface BatchOption {
  id: string;
  name: string;
  courseId: string;
  sessionId?: string | null;
  course?: { id: string; name: string } | null;
  session?: { id: string; name: string; endDate?: string } | null;
}

interface PreviewStudentDetail {
  id: string;
  firstName: string;
  lastName: string;
  enrollmentNumber?: string | null;
  dob?: string | null;
  bloodGroup?: string | null;
  phone?: string | null;
  emergencyContactPhone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  photoUrl?: string | null;
  signedPhotoUrl?: string | null;
  hasPhoto?: boolean;
  guardians?: Array<{ phone?: string | null; isPrimary?: boolean }>;
  course?: { id: string; name: string } | null;
  session?: { id: string; name: string; endDate?: string } | null;
  enrollments?: Array<{
    status: string;
    session?: { id: string; name: string; endDate?: string } | null;
    batch?: {
      id: string;
      name: string;
      course?: { id: string; name: string } | null;
      session?: { id: string; name: string; endDate?: string } | null;
    } | null;
  }>;
}

export default function IdCardStudioPage() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const [activeMode, setActiveMode] = useState<'single' | 'bulk'>('single');

  // Single student pass
  const [studentId, setStudentId] = useState('');
  const [loadingSingle, setLoadingSingle] = useState(false);

  // Bulk Session/Course/Batch filters
  const [bulkSessionId, setBulkSessionId] = useState<string>('ALL');
  const [bulkCourseId, setBulkCourseId] = useState<string>('ALL');
  const [bulkBatchId, setBulkBatchId] = useState<string>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [loadingBulk, setLoadingBulk] = useState(false);
  const [inspectedRosterStudent, setInspectedRosterStudent] =
    useState<PreviewStudentDetail | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const { sessions, currentSession } = useAcademicSessions();
  const { courses } = useCourses();

  const { data: branchesList = [] } = useQuery<BranchMeta[]>({
    queryKey: ['branches-idcard-meta', activeBranchId],
    queryFn: async () => {
      const res = await apiClient.get<BranchMeta[]>('/branches');
      return Array.isArray(res.data) ? res.data : [];
    },
    enabled: !!activeBranchId,
    staleTime: 5 * 60 * 1000,
  });

  const activeBranch = useMemo(
    () => branchesList.find((b) => b.id === activeBranchId) ?? branchesList[0] ?? null,
    [branchesList, activeBranchId],
  );

  const { data: batchesList = [] } = useQuery<BatchOption[]>({
    queryKey: ['operations-batches', activeBranchId],
    queryFn: async () => {
      const res = await apiClient.get<BatchOption[]>('/operations/batches', {
        params: { branchId: activeBranchId },
      });
      return Array.isArray(res.data) ? res.data : [];
    },
    enabled: !!activeBranchId,
    staleTime: 5 * 60 * 1000,
  });

  const filteredBatches = useMemo(() => {
    return batchesList.filter((b) => {
      if (bulkSessionId !== 'ALL' && b.sessionId !== bulkSessionId) return false;
      if (bulkCourseId !== 'ALL' && b.courseId !== bulkCourseId) return false;
      return true;
    });
  }, [batchesList, bulkSessionId, bulkCourseId]);

  useEffect(() => {
    if (bulkBatchId !== 'ALL' && !filteredBatches.some((b) => b.id === bulkBatchId)) {
      setBulkBatchId('ALL');
    }
  }, [filteredBatches, bulkBatchId]);

  const { data: singlePreviewStudent } = useQuery<PreviewStudentDetail | null>({
    queryKey: ['id-card-preview-student', studentId, activeBranchId],
    queryFn: async () => {
      const res = await apiClient.get<PreviewStudentDetail>(`/students/${studentId}`);
      return res.data;
    },
    enabled: Boolean(studentId && activeBranchId),
  });

  const {
    data: eligibleRoster = [],
    isLoading: loadingRoster,
    isFetching: fetchingRoster,
  } = useQuery<PreviewStudentDetail[]>({
    queryKey: [
      'id-cards-eligible',
      activeBranchId,
      bulkSessionId,
      bulkCourseId,
      bulkBatchId,
    ],
    queryFn: async () => {
      const res = await apiClient.get<PreviewStudentDetail[]>('/operations/id-cards/eligible', {
        params: {
          ...(bulkSessionId !== 'ALL' ? { sessionId: bulkSessionId } : {}),
          ...(bulkCourseId !== 'ALL' ? { courseId: bulkCourseId } : {}),
          ...(bulkBatchId !== 'ALL' ? { batchId: bulkBatchId } : {}),
        },
      });
      return Array.isArray(res.data) ? res.data : [];
    },
    enabled: Boolean(activeBranchId && activeMode === 'bulk'),
  });

  useEffect(() => {
    setSelectedIds(new Set(eligibleRoster.map((s) => s.id)));
  }, [eligibleRoster]);

  const previewStudent =
    activeMode === 'bulk' && inspectedRosterStudent
      ? inspectedRosterStudent
      : singlePreviewStudent ?? eligibleRoster[0] ?? null;

  const photosReadyCount = useMemo(
    () => eligibleRoster.filter((s) => Boolean(s.hasPhoto || s.photoUrl)).length,
    [eligibleRoster],
  );

  const downloadPdf = async (
    requestFn: () => Promise<{ data: Blob }>,
    filename: string,
    setLoader: (val: boolean) => void,
    successMessage: string,
  ) => {
    setErrorMsg('');
    setLoader(true);
    try {
      const response = await requestFn();
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(downloadUrl);
      toast.success(successMessage);
    } catch (err: unknown) {
      let message = getApiErrorMessage(err, 'Failed to generate ID card PDF.');
      const errObj = err as { response?: { data?: unknown } };
      if (errObj?.response?.data instanceof Blob) {
        try {
          const text = await errObj.response.data.text();
          const parsed = JSON.parse(text) as { message?: string | string[] };
          if (parsed?.message) {
            message = Array.isArray(parsed.message) ? parsed.message.join(', ') : parsed.message;
          }
        } catch {
          // Keep parsed fallback message when blob is not JSON
        }
      }
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setLoader(false);
    }
  };

  const handleDownloadSingle = () => {
    if (!studentId) return;
    void downloadPdf(
      () =>
        apiClient.get(`/operations/id-cards/student/${studentId}`, {
          responseType: 'blob',
        }),
      `student_id_card_${studentId}.pdf`,
      setLoadingSingle,
      'Student ID card PDF downloaded.',
    );
  };

  const handleDownloadBulk = () => {
    const selectedList = eligibleRoster
      .filter((s) => selectedIds.has(s.id))
      .map((s) => s.id);
    if (selectedList.length === 0) {
      toast.error('Select at least one student to print bulk ID cards.');
      return;
    }

    void downloadPdf(
      () =>
        apiClient.post(
          '/operations/id-cards/bulk',
          {
            ...(bulkSessionId !== 'ALL' ? { sessionId: bulkSessionId } : {}),
            ...(bulkCourseId !== 'ALL' ? { courseId: bulkCourseId } : {}),
            ...(bulkBatchId !== 'ALL' ? { batchId: bulkBatchId } : {}),
            studentIds: selectedList,
          },
          { responseType: 'blob' },
        ),
      'bulk_student_id_cards.pdf',
      setLoadingBulk,
      `Bulk ID card sheet (${selectedList.length} cards) downloaded.`,
    );
  };

  const toggleAllSelected = (checked: boolean) => {
    if (checked) {
      setSelectedIds(new Set(eligibleRoster.map((s) => s.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const toggleStudentSelection = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const activeEnrollment =
    previewStudent?.enrollments?.find((e) => e.status === 'ACTIVE') ??
    previewStudent?.enrollments?.[0];
  const previewCourseName =
    previewStudent?.course?.name ?? activeEnrollment?.batch?.course?.name ?? 'Unassigned';
  const previewBatchName = activeEnrollment?.batch?.name ?? 'Unassigned';
  const previewSession =
    previewStudent?.session ??
    activeEnrollment?.session ??
    activeEnrollment?.batch?.session ??
    currentSession ??
    null;
  const previewSessionName = previewSession?.name ?? `${new Date().getFullYear()}–${new Date().getFullYear() + 1}`;
  const previewValidThru = previewSession?.endDate
    ? formatShortDate(previewSession.endDate)
    : previewSessionName;
  const previewPhotoUrl = previewStudent?.signedPhotoUrl ?? previewStudent?.photoUrl ?? null;
  const previewInitials = previewStudent
    ? `${previewStudent.firstName.charAt(0)}${previewStudent.lastName.charAt(0)}`.toUpperCase()
    : 'NK';
  const previewName = previewStudent
    ? `${previewStudent.firstName} ${previewStudent.lastName}`
    : 'Select a Student';
  const previewEmergencyPhone =
    previewStudent?.emergencyContactPhone ??
    previewStudent?.guardians?.[0]?.phone ??
    previewStudent?.phone ??
    'N/A';
  const previewAddress = [
    previewStudent?.address,
    previewStudent?.city,
    previewStudent?.state,
    previewStudent?.pincode,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="ID Card Studio"
        description="Generate R2-photo student identity passes with live branch contact header, QR verification, and A4 2×2 bulk cut-sheet PDFs."
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/operations/inventory">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <Package className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Inventory
          </Link>
        </Button>
      </PageHeader>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive-subtle p-4 text-sm text-destructive"
        >
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Controls & Cohort Builder */}
        <div className="space-y-6 lg:col-span-7">
          <Tabs
            value={activeMode}
            onValueChange={(val) => setActiveMode(val as 'single' | 'bulk')}
            className="space-y-4"
          >
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="single" className="gap-1.5">
                <IdCard className="h-4 w-4" aria-hidden="true" />
                Single Student Pass
              </TabsTrigger>
              <TabsTrigger value="bulk" className="gap-1.5">
                <Users className="h-4 w-4" aria-hidden="true" />
                Bulk Cohort Generator
              </TabsTrigger>
            </TabsList>

            <TabsContent value="single">
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base">Individual Student Pass</CardTitle>
                    <Badge variant="outline">A4 Centered · 240 × 350 pt</Badge>
                  </div>
                  <CardDescription>
                    Search any enrolled student to preview their uploaded R2 portrait photo and print an official ID card PDF.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="idcard-student-select">Student Lookup</Label>
                    <StudentSearchCombobox
                      id="idcard-student-select"
                      value={studentId}
                      onChange={(val) => {
                        setInspectedRosterStudent(null);
                        setStudentId(val);
                      }}
                      disabled={loadingSingle}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/35 p-3.5 text-xs">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Camera className="h-4 w-4 text-primary" aria-hidden="true" />
                      <span>
                        {singlePreviewStudent
                          ? singlePreviewStudent.photoUrl
                            ? 'Uploaded R2 portrait photo will embed in PDF'
                            : 'No photo uploaded — crisp initials monogram renders automatically'
                          : 'Pick a student to check R2 portrait readiness'}
                      </span>
                    </div>
                    <Button
                      onClick={handleDownloadSingle}
                      disabled={!studentId || loadingSingle}
                      isLoading={loadingSingle}
                    >
                      {!loadingSingle && <Download className="h-4 w-4" aria-hidden="true" />}
                      {loadingSingle ? 'Generating PDF…' : 'Download Single ID Card'}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="bulk" className="space-y-4">
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Layers className="h-4 w-4 text-primary" aria-hidden="true" />
                      Filter By Session, Course &amp; Batch
                    </CardTitle>
                    <Badge variant="primary">A4 2×2 Cut Grid (4/page)</Badge>
                  </div>
                  <CardDescription>
                    Filter students cleanly across academic sessions, courses, or batches and export print-ready A4 PDF sheets with crop guides.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="bulk-session-filter" className="flex items-center gap-1 text-xs">
                        <CalendarRange className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                        Academic Session
                      </Label>
                      <Select value={bulkSessionId} onValueChange={setBulkSessionId}>
                        <SelectTrigger id="bulk-session-filter">
                          <SelectValue placeholder="All Sessions" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ALL">All Academic Sessions</SelectItem>
                          {sessions.map((s) => (
                            <SelectItem key={s.id} value={s.id}>
                              <span className="numeric">{s.name}</span>
                              {s.isCurrent ? ' (Current)' : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="bulk-course-filter" className="flex items-center gap-1 text-xs">
                        <GraduationCap className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                        Course Track
                      </Label>
                      <Select value={bulkCourseId} onValueChange={setBulkCourseId}>
                        <SelectTrigger id="bulk-course-filter">
                          <SelectValue placeholder="All Courses" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ALL">All Courses</SelectItem>
                          {courses.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="bulk-batch-filter" className="flex items-center gap-1 text-xs">
                        <Layers className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                        Batch
                      </Label>
                      <Select value={bulkBatchId} onValueChange={setBulkBatchId}>
                        <SelectTrigger id="bulk-batch-filter">
                          <SelectValue placeholder="All Batches" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ALL">All Batches</SelectItem>
                          {filteredBatches.map((b) => (
                            <SelectItem key={b.id} value={b.id}>
                              {b.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/35 p-3.5 text-xs">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="numeric font-semibold text-foreground">
                        {eligibleRoster.length} matching students
                      </span>
                      <Badge variant="outline" className="numeric gap-1">
                        <Camera className="h-3 w-3 text-primary" aria-hidden="true" />
                        {photosReadyCount}/{eligibleRoster.length} Photos Ready
                      </Badge>
                      {fetchingRoster && !loadingRoster && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden="true" />
                      )}
                    </div>

                    <Button
                      onClick={handleDownloadBulk}
                      disabled={selectedIds.size === 0 || loadingBulk}
                      isLoading={loadingBulk}
                    >
                      {!loadingBulk && <Download className="h-4 w-4" aria-hidden="true" />}
                      {loadingBulk
                        ? 'Compiling PDF Sheet…'
                        : `Print ${selectedIds.size} Selected Card${selectedIds.size === 1 ? '' : 's'}`}
                    </Button>
                  </div>

                  {/* Eligible Roster Selection Table */}
                  <div className="overflow-hidden rounded-xl border border-border">
                    {loadingRoster ? (
                      <TableSkeleton rows={5} columns={4} />
                    ) : eligibleRoster.length === 0 ? (
                      <EmptyState
                        type="students"
                        title="No active students match these filters"
                        description="Broaden your session, course, or batch filters to stage students for printing."
                        className="py-8"
                      />
                    ) : (
                      <div className="max-h-[360px] overflow-y-auto">
                        <Table aria-label="Eligible students for bulk ID card printing">
                          <TableHeader>
                            <TableRow>
                              <TableHead className="w-10">
                                <Checkbox
                                  aria-label="Select all matched students"
                                  checked={
                                    eligibleRoster.length > 0 &&
                                    selectedIds.size === eligibleRoster.length
                                  }
                                  onChange={(e) => toggleAllSelected(e.target.checked)}
                                />
                              </TableHead>
                              <TableHead>Student</TableHead>
                              <TableHead>Photo</TableHead>
                              <TableHead className="text-right">Preview</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {eligibleRoster.map((stu) => {
                              const checked = selectedIds.has(stu.id);
                              return (
                                <TableRow key={stu.id}>
                                  <TableCell>
                                    <Checkbox
                                      aria-label={`Select ${stu.firstName} ${stu.lastName}`}
                                      checked={checked}
                                      onChange={(e) =>
                                        toggleStudentSelection(stu.id, e.target.checked)
                                      }
                                    />
                                  </TableCell>
                                  <TableCell>
                                    <div className="font-medium text-foreground">
                                      {stu.firstName} {stu.lastName}
                                    </div>
                                    <div className="numeric text-xs text-muted-foreground">
                                      {stu.enrollmentNumber || 'Pending ID'} ·{' '}
                                      {stu.enrollments?.[0]?.batch?.name ||
                                        stu.course?.name ||
                                        'Unassigned'}
                                    </div>
                                  </TableCell>
                                  <TableCell>
                                    {stu.hasPhoto || stu.photoUrl ? (
                                      <Badge variant="success" className="gap-1 text-[10px]">
                                        <CheckSquare className="h-3 w-3" aria-hidden="true" />
                                        R2 Photo
                                      </Badge>
                                    ) : (
                                      <Badge variant="secondary" className="text-[10px]">
                                        Initials
                                      </Badge>
                                    )}
                                  </TableCell>
                                  <TableCell className="text-right">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => setInspectedRosterStudent(stu)}
                                    >
                                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                      Preview
                                    </Button>
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>

        {/* Right: Executive Live Card Preview */}
        <div className="lg:col-span-5">
          <Card className="lg:sticky lg:top-20">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                  Executive Pass Preview
                </CardTitle>
                <Badge variant="secondary">Live Print Layout</Badge>
              </div>
              <CardDescription>
                Reflects live branch address/contact info, student R2 photo, QR code, and session validity.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex justify-center pb-8">
              <div className="w-[272px] overflow-hidden rounded-2xl border border-border bg-card shadow-md">
                {/* Editorial Slate Header + Emerald Strip */}
                <div className="border-b-[3px] border-emerald-600 bg-sidebar px-4 py-3 text-center text-sidebar-accent-foreground">
                  <p className="text-xs font-bold tracking-wider">NKC INSTITUTE</p>
                  <p className="mt-0.5 text-[11px] font-semibold text-emerald-300">
                    {activeBranch
                      ? `${activeBranch.name}${activeBranch.code ? ` (${activeBranch.code})` : ''}`
                      : 'Authorized Student Pass'}
                  </p>
                  {(activeBranch?.address || activeBranch?.city) && (
                    <p className="mt-0.5 line-clamp-1 text-[9px] text-sidebar-foreground/80">
                      {[activeBranch.address, activeBranch.city].filter(Boolean).join(', ')}
                    </p>
                  )}
                  {activeBranch?.contactPhone && (
                    <p className="numeric text-[9px] text-sidebar-foreground/65">
                      Tel: {activeBranch.contactPhone}
                    </p>
                  )}
                </div>

                {/* Card Body */}
                <div className="space-y-3 px-4 py-4">
                  {/* Photo or Monogram */}
                  <div className="mx-auto flex h-24 w-20 items-center justify-center overflow-hidden rounded-lg border border-border bg-primary-subtle">
                    {previewPhotoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={previewPhotoUrl}
                        alt={previewName}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="text-xl font-bold text-emerald-800 dark:text-emerald-300">
                        {previewInitials}
                      </span>
                    )}
                  </div>

                  {/* Name & ID Pill */}
                  <div className="text-center">
                    <p className="truncate text-sm font-bold text-foreground">{previewName}</p>
                    <span className="numeric mt-1 inline-block rounded-md bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      ID: {previewStudent?.enrollmentNumber || 'NKC-PREVIEW'}
                    </span>
                  </div>

                  {/* Metadata Rows */}
                  <div className="space-y-1 border-t border-border/70 pt-2.5 text-[11px]">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-muted-foreground">COURSE</span>
                      <span className="truncate text-right font-medium text-foreground">
                        {previewCourseName}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-muted-foreground">BATCH</span>
                      <span className="truncate text-right font-medium text-foreground">
                        {previewBatchName}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-muted-foreground">SESSION / BLOOD</span>
                      <span className="numeric text-right font-medium text-foreground">
                        {previewSessionName} ·{' '}
                        <span className="font-bold text-rose-700 dark:text-rose-400">
                          {formatBloodGroup(previewStudent?.bloodGroup)}
                        </span>
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-muted-foreground">DOB / SOS</span>
                      <span className="numeric truncate text-right font-medium text-foreground">
                        {formatShortDate(previewStudent?.dob)} · {previewEmergencyPhone}
                      </span>
                    </div>
                    {previewAddress && (
                      <div className="text-[10px] leading-snug text-muted-foreground">
                        <span className="font-semibold">ADDR: </span>
                        <span className="line-clamp-2">{previewAddress}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Footer Verification Band */}
                <div className="flex items-center justify-between border-t border-border bg-muted/45 px-4 py-2.5">
                  <div className="min-w-0 space-y-1">
                    <p className="numeric text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                      VALID THRU: {previewValidThru}
                    </p>
                    {activeBranch?.email && (
                      <p className="truncate text-[9px] text-muted-foreground">
                        {activeBranch.email}
                      </p>
                    )}
                    <p className="pt-1 text-[9px] text-muted-foreground">
                      Authorized Signatory
                    </p>
                  </div>
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded border border-border bg-card text-foreground">
                    <QrCode className="h-7 w-7" aria-hidden="true" />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
