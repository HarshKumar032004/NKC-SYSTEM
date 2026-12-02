'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  BadgeCheck,
  Download,
  IdCard,
  Loader2,
  Package,
  Printer,
  QrCode,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
import { useAuthStore } from '@/store/auth-store';
import {
  BatchSearchCombobox,
  StudentSearchCombobox,
} from '@/components/operations/entity-combobox';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';

interface StudentPreview {
  id: string;
  firstName: string;
  lastName: string;
  enrollmentNumber: string;
  phone?: string | null;
  course?: { id: string; name: string } | null;
  session?: { id: string; name: string } | null;
  enrollments?: Array<{
    status: string;
    session?: { id: string; name: string } | null;
    batch?: {
      id: string;
      name: string;
      course?: { id: string; name: string } | null;
      session?: { id: string; name: string } | null;
    } | null;
  }>;
}

interface BatchPreview {
  id: string;
  name: string;
  course?: { id: string; name: string } | null;
  session?: { id: string; name: string } | null;
}

export default function IdCardPrintCenterPage() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const { currentSession } = useAcademicSessions();
  const [studentId, setStudentId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [isGeneratingSingle, setIsGeneratingSingle] = useState(false);
  const [isGeneratingBulk, setIsGeneratingBulk] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const { data: previewStudent } = useQuery<StudentPreview>({
    queryKey: ['id-card-preview-student', activeBranchId, studentId],
    queryFn: async () => (await apiClient.get<StudentPreview>(`/students/${studentId}`)).data,
    enabled: !!activeBranchId && !!studentId,
  });

  const { data: batchesList = [] } = useQuery<BatchPreview[]>({
    queryKey: ['batch-selector', activeBranchId],
    queryFn: async () =>
      (
        await apiClient.get<BatchPreview[]>('/operations/batches', {
          params: { branchId: activeBranchId },
        })
      ).data,
    enabled: !!activeBranchId && !!batchId,
    staleTime: 5 * 60 * 1000,
  });

  const handleDownload = async (
    url: string,
    filename: string,
    setLoader: (val: boolean) => void,
    successMessage: string,
  ) => {
    setLoader(true);
    setErrorMsg('');
    try {
      const response = await apiClient.get(url, { responseType: 'blob' });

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

  const selectedBatch = batchesList.find((b) => b.id === batchId);
  const activeEnrollment =
    previewStudent?.enrollments?.find((e) => e.status === 'ACTIVE') ??
    previewStudent?.enrollments?.[0];
  const previewBatchName =
    activeEnrollment?.batch?.name ?? selectedBatch?.name ?? 'Batch Unassigned';
  const previewCourseName =
    previewStudent?.course?.name ??
    activeEnrollment?.batch?.course?.name ??
    selectedBatch?.course?.name ??
    'Unassigned Track';
  const previewSessionName =
    previewStudent?.session?.name ??
    activeEnrollment?.session?.name ??
    activeEnrollment?.batch?.session?.name ??
    selectedBatch?.session?.name ??
    currentSession?.name ??
    `${new Date().getFullYear()}–${new Date().getFullYear() + 1}`;

  const previewName = previewStudent
    ? `${previewStudent.firstName} ${previewStudent.lastName}`
    : selectedBatch
      ? `${selectedBatch.name} Batch Sheet`
      : 'Select a Student or Batch';

  const previewInitials = previewStudent
    ? `${previewStudent.firstName.charAt(0)}${previewStudent.lastName.charAt(0)}`.toUpperCase()
    : 'NK';

  const previewIdLabel = previewStudent?.enrollmentNumber ?? 'NKC-ID-PREVIEW';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="ID Card Studio"
        description="Generate print-ready PDF identity passes for individual students or full batch cohorts."
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/operations/inventory">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <Package className="h-3.5 w-3.5" aria-hidden="true" />
            Inventory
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
        {/* Left Controls */}
        <div className="space-y-6 lg:col-span-7">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <IdCard className="h-4 w-4 text-primary" aria-hidden="true" />
                  Single Student ID Card
                </CardTitle>
                <Badge variant="outline">240 × 350 pt</Badge>
              </div>
              <CardDescription>
                Search by student name or enrollment code to compile an instant individual ID card PDF.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="id-card-student-select">Student</Label>
                <StudentSearchCombobox
                  id="id-card-student-select"
                  value={studentId}
                  onChange={setStudentId}
                  disabled={isGeneratingSingle}
                />
              </div>
              <Button
                className="w-full"
                disabled={!studentId || isGeneratingSingle}
                onClick={() =>
                  handleDownload(
                    `/operations/id-cards/student/${studentId}`,
                    `id_card_${studentId}.pdf`,
                    setIsGeneratingSingle,
                    'Student ID card PDF downloaded',
                  )
                }
              >
                {isGeneratingSingle ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Generating PDF…
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" aria-hidden="true" />
                    Download Student ID PDF
                  </>
                )}
              </Button>
            </CardContent>
          </Card>

          <Card className="border-primary/25 bg-primary-subtle/25">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base text-primary">
                  <Users className="h-4 w-4" aria-hidden="true" />
                  Bulk Batch Print Sheet
                </CardTitle>
                <Badge variant="primary">4 Cards / A4 Sheet</Badge>
              </div>
              <CardDescription>
                Export a multi-card print layout compiled for every active student enrolled in the selected batch.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="id-card-batch-select">Batch</Label>
                <BatchSearchCombobox
                  id="id-card-batch-select"
                  value={batchId}
                  onChange={setBatchId}
                  disabled={isGeneratingBulk}
                />
              </div>
              <Button
                className="w-full"
                disabled={!batchId || isGeneratingBulk}
                onClick={() =>
                  handleDownload(
                    `/operations/id-cards/batch/${batchId}`,
                    `batch_${batchId}_ids.pdf`,
                    setIsGeneratingBulk,
                    'Batch ID cards PDF downloaded',
                  )
                }
              >
                {isGeneratingBulk ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Compiling Batch Pages…
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" aria-hidden="true" />
                    Generate Batch PDFs
                  </>
                )}
              </Button>

              <div className="rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
                <div className="flex items-center gap-2 font-semibold text-foreground">
                  <Printer className="h-4 w-4 text-primary" aria-hidden="true" />
                  Print Calibration Specifications
                </div>
                <ul className="mt-2 list-inside list-disc space-y-1">
                  <li>Paper Format: Standard A4 (210 × 297 mm)</li>
                  <li>Print Scale: Actual Size / 100% (disable fit-to-page scaling)</li>
                  <li>Crop &amp; trim guides included around every 240 × 350 pt pass</li>
                </ul>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Live Mockup Preview */}
        <div className="lg:col-span-5">
          <Card className="h-full">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <BadgeCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                Live Pass Preview
              </CardTitle>
              <CardDescription>
                Editorial card proportion preview synchronized with your active selection.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-center justify-center pb-8 pt-2">
              <div className="w-full max-w-[290px] overflow-hidden rounded-2xl border border-border-strong bg-card shadow-md">
                {/* Editorial Charcoal Header Band */}
                <div className="relative overflow-hidden bg-sidebar px-5 py-4 text-sidebar-accent-foreground">
                  <div
                    className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-teal-500/20 blur-xl"
                    aria-hidden="true"
                  />
                  <div className="relative flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sidebar-primary font-mono text-xs font-bold text-sidebar-primary-foreground">
                        N
                      </span>
                      <div>
                        <p className="text-xs font-bold tracking-wide">NKC INSTITUTE</p>
                        <p className="font-mono text-[9px] uppercase tracking-widest text-sidebar-foreground/70">
                          Student Identity Pass
                        </p>
                      </div>
                    </div>
                    <ShieldCheck className="h-4 w-4 text-sidebar-primary" aria-hidden="true" />
                  </div>
                </div>

                {/* Card Body */}
                <div className="flex flex-col items-center space-y-4 px-5 py-6 text-center">
                  <Avatar className="h-20 w-20 rounded-2xl border-2 border-primary/30 shadow-xs">
                    <AvatarFallback className="rounded-2xl bg-primary-subtle font-mono text-xl font-bold text-primary">
                      {previewInitials}
                    </AvatarFallback>
                  </Avatar>

                  <div className="space-y-1">
                    <h3 className="text-base font-bold tracking-tight text-foreground">
                      {previewName}
                    </h3>
                    <p className="numeric inline-flex items-center rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-semibold text-foreground">
                      {previewIdLabel}
                    </p>
                  </div>

                  <div className="w-full space-y-2 rounded-xl border border-border bg-muted/40 p-3 text-left text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Course</span>
                      <span className="font-semibold text-foreground">{previewCourseName}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Cohort</span>
                      <span className="font-semibold text-foreground">{previewBatchName}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Status</span>
                      <Badge variant="success" className="text-[10px]">
                        Verified
                      </Badge>
                    </div>
                    {previewStudent?.phone && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">Contact</span>
                        <span className="numeric font-medium text-foreground">
                          {previewStudent.phone}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex w-full items-center justify-between border-t border-border/80 pt-3">
                    <div className="text-left">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Academic Session
                      </p>
                      <p className="numeric text-xs font-semibold text-foreground">
                        {previewSessionName}
                      </p>
                    </div>
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-muted/50 text-foreground">
                      <QrCode className="h-6 w-6 text-primary" aria-hidden="true" />
                    </div>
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
