'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  Award,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Gavel,
  Loader2,
  MessageSquareWarning,
  Search,
  Send,
  UserX,
} from 'lucide-react';
import {
  WHATSAPP_TEMPLATE_DEFAULTS,
  type GeneralWhatsappCategory,
  type WhatsappAbsentCandidateDto,
  type WhatsappCandidateBase,
  type WhatsappDispatchContext,
  type WhatsappDispatchResponseDto,
  type WhatsappExamResultCandidateDto,
  type WhatsappFineComplaintCandidateDto,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useBatches } from '@/lib/hooks/use-batches';
import { useAuthStore } from '@/store/auth-store';
import { WhatsappPreviewModal } from '@/components/whatsapp/WhatsappPreviewModal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState } from '@/components/ui/empty-state';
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
import { TableSkeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

interface SendAlertsTabProps {
  onDispatched?: (res: WhatsappDispatchResponseDto) => void;
}

interface ExamSummaryItem {
  id: string;
  name: string;
  examDate: string;
  batch?: { id: string; name: string } | null;
}

function getTodayIstDateString(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

const TEMPLATE_DEFAULTS_MAP = new Map<
  GeneralWhatsappCategory,
  (typeof WHATSAPP_TEMPLATE_DEFAULTS)[GeneralWhatsappCategory]
>([
  ['ABSENT', WHATSAPP_TEMPLATE_DEFAULTS.ABSENT],
  ['EXAM_RESULT', WHATSAPP_TEMPLATE_DEFAULTS.EXAM_RESULT],
  ['FINE', WHATSAPP_TEMPLATE_DEFAULTS.FINE],
  ['COMPLAIN', WHATSAPP_TEMPLATE_DEFAULTS.COMPLAIN],
]);

const GENERAL_CATEGORY_CARDS: Array<{
  category: GeneralWhatsappCategory;
  title: string;
  subtitle: string;
  icon: typeof UserX;
}> = [
  {
    category: 'ABSENT',
    title: 'Absent Alert',
    subtitle: 'Notify parents of absent students by date & batch',
    icon: UserX,
  },
  {
    category: 'EXAM_RESULT',
    title: 'Exam Result',
    subtitle: 'Send marks, percentage & rank for an exam',
    icon: Award,
  },
  {
    category: 'FINE',
    title: 'Fine Notice',
    subtitle: 'Share recorded penalties or custom fine alerts',
    icon: Gavel,
  },
  {
    category: 'COMPLAIN',
    title: 'Complaint Notice',
    subtitle: 'Alert parents about conduct or academic concerns',
    icon: MessageSquareWarning,
  },
];

export function SendAlertsTab({ onDispatched }: SendAlertsTabProps) {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const [category, setCategory] = useState<GeneralWhatsappCategory>('ABSENT');

  // Absent filters
  const [absentDate, setAbsentDate] = useState<string>(() => getTodayIstDateString());
  const [batchId, setBatchId] = useState<string>('ALL');

  // Exam Result filters
  const [selectedExamId, setSelectedExamId] = useState<string>('');

  // Fine & Complaint mode / fields
  const [fineComplaintSource, setFineComplaintSource] = useState<'RECORDED' | 'CUSTOM'>('RECORDED');
  const [studentSearch, setStudentSearch] = useState<string>('');
  const [fineAmountRupees, setFineAmountRupees] = useState<string>('');
  const [fineReason, setFineReason] = useState<string>('');
  const [complaintDetails, setComplaintDetails] = useState<string>('');
  const [incidentDate, setIncidentDate] = useState<string>(() => getTodayIstDateString());

  // Selection & modal state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedFineRecords, setSelectedFineRecords] = useState<
    Map<string, WhatsappFineComplaintCandidateDto>
  >(() => new Map());
  const [previewOpen, setPreviewOpen] = useState(false);

  const { batches } = useBatches({ activeOnly: true });

  const { data: exams = [] } = useQuery<ExamSummaryItem[]>({
    queryKey: ['whatsapp-exams-list', activeBranchId],
    queryFn: async () => {
      const res = await apiClient.get<ExamSummaryItem[]>('/exams', {
        params: { branchId: activeBranchId },
      });
      return Array.isArray(res.data) ? res.data : [];
    },
    enabled: Boolean(activeBranchId && category === 'EXAM_RESULT'),
    staleTime: 60 * 1000,
  });

  const filteredExams = useMemo(() => {
    if (batchId === 'ALL') return exams;
    return exams.filter((ex) => ex.batch?.id === batchId);
  }, [exams, batchId]);

  const {
    data: absentCandidates = [],
    isLoading: loadingAbsent,
    isError: absentError,
    error: absentErrObj,
  } = useQuery<WhatsappAbsentCandidateDto[]>({
    queryKey: ['whatsapp-absent-candidates', activeBranchId, absentDate, batchId],
    queryFn: async () => {
      const res = await apiClient.get<WhatsappAbsentCandidateDto[]>('/whatsapp/candidates/absent', {
        params: {
          branchId: activeBranchId,
          date: absentDate,
          ...(batchId !== 'ALL' ? { batchId } : {}),
        },
      });
      return res.data;
    },
    enabled: Boolean(activeBranchId && category === 'ABSENT' && absentDate),
  });

  const {
    data: examCandidates = [],
    isLoading: loadingExam,
    isError: examError,
    error: examErrObj,
  } = useQuery<WhatsappExamResultCandidateDto[]>({
    queryKey: ['whatsapp-exam-candidates', activeBranchId, selectedExamId, batchId],
    queryFn: async () => {
      const res = await apiClient.get<WhatsappExamResultCandidateDto[]>(
        '/whatsapp/candidates/exam-results',
        {
          params: {
            branchId: activeBranchId,
            examId: selectedExamId,
            ...(batchId !== 'ALL' ? { batchId } : {}),
          },
        },
      );
      return res.data;
    },
    enabled: Boolean(activeBranchId && category === 'EXAM_RESULT' && selectedExamId),
  });

  const fineOrComplaintType = category === 'FINE' ? 'FINE' : 'COMPLAINT';
  const {
    data: finesComplaintsData,
    isLoading: loadingFinesComplaints,
    isError: finesError,
    error: finesErrObj,
  } = useQuery<{
    records: WhatsappFineComplaintCandidateDto[];
    students: WhatsappCandidateBase[];
  }>({
    queryKey: [
      'whatsapp-fines-complaints-candidates',
      activeBranchId,
      fineOrComplaintType,
      batchId,
      studentSearch.trim(),
    ],
    queryFn: async () => {
      const res = await apiClient.get<{
        records: WhatsappFineComplaintCandidateDto[];
        students: WhatsappCandidateBase[];
      }>('/whatsapp/candidates/fines-complaints', {
        params: {
          branchId: activeBranchId,
          type: fineOrComplaintType,
          ...(batchId !== 'ALL' ? { batchId } : {}),
          ...(studentSearch.trim() ? { search: studentSearch.trim() } : {}),
        },
      });
      return res.data;
    },
    enabled: Boolean(
      activeBranchId && (category === 'FINE' || category === 'COMPLAIN'),
    ),
  });

  const switchCategory = (nextCat: GeneralWhatsappCategory) => {
    setCategory(nextCat);
    setSelectedIds([]);
    setSelectedFineRecords(new Map());
  };

  const activeRows: WhatsappCandidateBase[] = useMemo(() => {
    if (category === 'ABSENT') return absentCandidates;
    if (category === 'EXAM_RESULT') return examCandidates;
    if (category === 'FINE' || category === 'COMPLAIN') {
      if (fineComplaintSource === 'RECORDED') {
        const seen = new Set<string>();
        return (finesComplaintsData?.records ?? []).filter((r) => {
          if (seen.has(r.studentId)) return false;
          seen.add(r.studentId);
          return true;
        });
      }
      return finesComplaintsData?.students ?? [];
    }
    return [];
  }, [
    category,
    absentCandidates,
    examCandidates,
    fineComplaintSource,
    finesComplaintsData,
  ]);

  const allRowIds = useMemo(() => activeRows.map((r) => r.studentId), [activeRows]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const isAllSelected =
    allRowIds.length > 0 && allRowIds.every((id) => selectedSet.has(id));

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds([]);
      setSelectedFineRecords(new Map());
      return;
    }
    setSelectedIds(allRowIds);
    if (fineComplaintSource === 'RECORDED' && (category === 'FINE' || category === 'COMPLAIN')) {
      const nextMap = new Map<string, WhatsappFineComplaintCandidateDto>();
      for (const rec of activeRows as WhatsappFineComplaintCandidateDto[]) {
        nextMap.set(rec.studentId, rec);
      }
      setSelectedFineRecords(nextMap);
    }
  };

  const toggleStudent = (row: WhatsappCandidateBase) => {
    setSelectedIds((prev) => {
      const exists = prev.includes(row.studentId);
      if (exists) {
        return prev.filter((id) => id !== row.studentId);
      }
      return [...prev, row.studentId];
    });
    if (
      fineComplaintSource === 'RECORDED' &&
      (category === 'FINE' || category === 'COMPLAIN')
    ) {
      const rec = row as WhatsappFineComplaintCandidateDto;
      setSelectedFineRecords((prev) => {
        const next = new Map(prev);
        if (next.has(row.studentId)) {
          next.delete(row.studentId);
        } else {
          next.set(row.studentId, rec);
        }
        return next;
      });
    }
  };

  const dispatchContext = useMemo<WhatsappDispatchContext>(() => {
    if (category === 'ABSENT') {
      return {
        date: absentDate,
        ...(batchId !== 'ALL' ? { batchId } : {}),
      };
    }

    if (category === 'EXAM_RESULT') {
      return {
        examId: selectedExamId || undefined,
        ...(batchId !== 'ALL' ? { batchId } : {}),
      };
    }

    if (category === 'FINE') {
      if (fineComplaintSource === 'RECORDED') {
        const entries: Array<[string, { fineAmountPaise: number; fineReason: string; date: string }]> = [];
        for (const id of selectedIds) {
          const rec = selectedFineRecords.get(id);
          if (rec) {
            entries.push([
              id,
              {
                fineAmountPaise: rec.fineAmountPaise,
                fineReason: rec.title || rec.description,
                date: rec.incidentDate,
              },
            ]);
          }
        }
        return {
          date: incidentDate,
          ...(batchId !== 'ALL' ? { batchId } : {}),
          studentOverrides: Object.fromEntries(entries),
        };
      }
      const paise = Math.round((Number(fineAmountRupees) || 0) * 100);
      return {
        date: incidentDate,
        fineAmountPaise: paise,
        fineReason: fineReason.trim() || undefined,
        ...(batchId !== 'ALL' ? { batchId } : {}),
      };
    }

    // COMPLAIN
    if (fineComplaintSource === 'RECORDED') {
      const entries: Array<[string, { complaintDetails: string; date: string }]> = [];
      for (const id of selectedIds) {
        const rec = selectedFineRecords.get(id);
        if (rec) {
          entries.push([
            id,
            {
              complaintDetails: rec.description || rec.title,
              date: rec.incidentDate,
            },
          ]);
        }
      }
      return {
        date: incidentDate,
        ...(batchId !== 'ALL' ? { batchId } : {}),
        studentOverrides: Object.fromEntries(entries),
      };
    }

    return {
      date: incidentDate,
      complaintDetails: complaintDetails.trim() || undefined,
      ...(batchId !== 'ALL' ? { batchId } : {}),
    };
  }, [
    category,
    absentDate,
    batchId,
    selectedExamId,
    fineComplaintSource,
    selectedIds,
    selectedFineRecords,
    incidentDate,
    fineAmountRupees,
    fineReason,
    complaintDetails,
  ]);

  const canOpenPreview = useMemo(() => {
    if (selectedIds.length === 0) return false;
    if (category === 'EXAM_RESULT') return Boolean(selectedExamId);
    if (category === 'FINE' && fineComplaintSource === 'CUSTOM') {
      return (Number(fineAmountRupees) || 0) > 0 && fineReason.trim().length > 0;
    }
    if (category === 'COMPLAIN' && fineComplaintSource === 'CUSTOM') {
      return complaintDetails.trim().length > 0;
    }
    return true;
  }, [
    selectedIds.length,
    category,
    selectedExamId,
    fineComplaintSource,
    fineAmountRupees,
    fineReason,
    complaintDetails,
  ]);

  const isLoadingRows =
    (category === 'ABSENT' && loadingAbsent) ||
    (category === 'EXAM_RESULT' && loadingExam) ||
    ((category === 'FINE' || category === 'COMPLAIN') && loadingFinesComplaints);

  return (
    <div className="space-y-5">
      {/* Category Selector (Strictly 4 non-fee categories ONLY) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {GENERAL_CATEGORY_CARDS.map((card) => {
          const active = category === card.category;
          const Icon = card.icon;
          return (
            <button
              key={card.category}
              type="button"
              onClick={() => switchCategory(card.category)}
              className={cn(
                'flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors',
                active
                  ? 'border-primary bg-primary-subtle/70 shadow-xs'
                  : 'border-border bg-card hover:border-border-strong hover:bg-muted/35',
              )}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <div
                  className={cn(
                    'flex h-9 w-9 items-center justify-center rounded-lg',
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground',
                  )}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
                {active && (
                  <Badge variant="primary" className="text-[10px]">
                    Selected
                  </Badge>
                )}
              </div>
              <div>
                <div className="text-sm font-semibold text-foreground">{card.title}</div>
                <p className="mt-0.5 text-xs text-muted-foreground">{card.subtitle}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Filters & Context Card */}
      <Card>
        <CardHeader className="border-b border-border pb-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">
                {TEMPLATE_DEFAULTS_MAP.get(category)?.defaultTitle}
              </CardTitle>
              <CardDescription>{TEMPLATE_DEFAULTS_MAP.get(category)?.description}</CardDescription>
            </div>
            {(category === 'FINE' || category === 'COMPLAIN') && (
              <div className="inline-flex rounded-lg border border-border bg-muted/40 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setFineComplaintSource('RECORDED');
                    setSelectedIds([]);
                    setSelectedFineRecords(new Map());
                  }}
                  className={cn(
                    'rounded-md px-3 py-1 text-xs font-medium transition-colors',
                    fineComplaintSource === 'RECORDED'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  From Recorded {category === 'FINE' ? 'Fines' : 'Complaints'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFineComplaintSource('CUSTOM');
                    setSelectedIds([]);
                    setSelectedFineRecords(new Map());
                  }}
                  className={cn(
                    'rounded-md px-3 py-1 text-xs font-medium transition-colors',
                    fineComplaintSource === 'CUSTOM'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Custom Message &amp; Students
                </button>
              </div>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {/* Batch filter applies cleanly across all 4 categories */}
            <div className="space-y-1.5">
              <Label htmlFor="wa-batch-filter" className="text-xs font-medium">
                Batch Filter
              </Label>
              <Select
                value={batchId}
                onValueChange={(val) => {
                  setBatchId(val);
                  setSelectedIds([]);
                }}
              >
                <SelectTrigger id="wa-batch-filter">
                  <SelectValue placeholder="All Active Batches" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Active Batches</SelectItem>
                  {batches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {category === 'ABSENT' && (
              <div className="space-y-1.5">
                <Label htmlFor="wa-absent-date" className="text-xs font-medium">
                  Attendance Date
                </Label>
                <div className="relative">
                  <Calendar className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="wa-absent-date"
                    type="date"
                    value={absentDate}
                    onChange={(e) => {
                      setAbsentDate(e.target.value);
                      setSelectedIds([]);
                    }}
                    className="pl-9"
                  />
                </div>
              </div>
            )}

            {category === 'EXAM_RESULT' && (
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="wa-exam-select" className="text-xs font-medium">
                  Select Exam *
                </Label>
                <Select
                  value={selectedExamId}
                  onValueChange={(val) => {
                    setSelectedExamId(val);
                    setSelectedIds([]);
                  }}
                >
                  <SelectTrigger id="wa-exam-select">
                    <SelectValue placeholder="Choose an exam with entered marks..." />
                  </SelectTrigger>
                  <SelectContent>
                    {filteredExams.length === 0 ? (
                      <div className="px-3 py-2 text-xs text-muted-foreground">
                        No exams available for this filter
                      </div>
                    ) : (
                      filteredExams.map((ex) => (
                        <SelectItem key={ex.id} value={ex.id}>
                          {ex.name}
                          {ex.batch?.name ? ` • ${ex.batch.name}` : ''}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
            )}

            {(category === 'FINE' || category === 'COMPLAIN') && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="wa-student-search" className="text-xs font-medium">
                    Search Students
                  </Label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="wa-student-search"
                      placeholder="Name or enrollment no..."
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      className="pl-9"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wa-incident-date" className="text-xs font-medium">
                    Incident Date
                  </Label>
                  <Input
                    id="wa-incident-date"
                    type="date"
                    value={incidentDate}
                    onChange={(e) => setIncidentDate(e.target.value)}
                  />
                </div>
              </>
            )}
          </div>

          {category === 'FINE' && fineComplaintSource === 'CUSTOM' && (
            <div className="grid grid-cols-1 gap-4 rounded-xl border border-border bg-muted/25 p-4 md:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="wa-fine-amount" className="text-xs font-medium">
                  Fine Amount (₹) *
                </Label>
                <NumericInput
                  id="wa-fine-amount"
                  allowDecimal
                  maxDecimals={2}
                  placeholder="e.g. 500"
                  value={fineAmountRupees}
                  onValueChange={setFineAmountRupees}
                />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="wa-fine-reason" className="text-xs font-medium">
                  Fine Reason *
                </Label>
                <Input
                  id="wa-fine-reason"
                  placeholder="e.g. Late library return / lab apparatus breakage"
                  value={fineReason}
                  onChange={(e) => setFineReason(e.target.value)}
                  maxLength={240}
                />
              </div>
            </div>
          )}

          {category === 'COMPLAIN' && fineComplaintSource === 'CUSTOM' && (
            <div className="space-y-1.5 rounded-xl border border-border bg-muted/25 p-4">
              <Label htmlFor="wa-complaint-details" className="text-xs font-medium">
                Complaint Details *
              </Label>
              <Textarea
                id="wa-complaint-details"
                placeholder="Describe the academic or conduct concern cleanly for parents..."
                value={complaintDetails}
                onChange={(e) => setComplaintDetails(e.target.value)}
                rows={3}
                maxLength={500}
              />
            </div>
          )}

          {/* Candidate Selection Table */}
          <div className="overflow-hidden rounded-xl border border-border">
            {category === 'EXAM_RESULT' && !selectedExamId ? (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                <ClipboardList className="h-8 w-8 text-muted-foreground/60" aria-hidden="true" />
                <p className="text-sm font-medium text-foreground">
                  Select an exam above to load students &amp; ranks
                </p>
                <p className="text-xs text-muted-foreground">
                  Marks summary, percentage, and class rank are automatically populated from published/saved exam results.
                </p>
              </div>
            ) : isLoadingRows ? (
              <TableSkeleton rows={5} columns={5} />
            ) : (category === 'ABSENT' && absentError) ||
              (category === 'EXAM_RESULT' && examError) ||
              ((category === 'FINE' || category === 'COMPLAIN') && finesError) ? (
              <div className="p-6 text-sm text-rose-700 dark:text-rose-300">
                {getApiErrorMessage(
                  absentErrObj || examErrObj || finesErrObj,
                  'Failed to load recipients.',
                )}
              </div>
            ) : activeRows.length === 0 ? (
              <EmptyState
                type="search"
                title="No matching recipients"
                description={
                  category === 'ABSENT'
                    ? 'No students were marked ABSENT for the selected date and batch.'
                    : category === 'EXAM_RESULT'
                      ? 'No marks have been recorded for this exam yet.'
                      : 'Try clearing filters or switching between Recorded and Custom modes.'
                }
              />
            ) : (
              <Table aria-label="WhatsApp alert recipients">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox
                        aria-label="Select all students"
                        checked={isAllSelected}
                        onChange={toggleSelectAll}
                      />
                    </TableHead>
                    <TableHead>Student</TableHead>
                    <TableHead>Batch</TableHead>
                    <TableHead>Parent Contact</TableHead>
                    {category === 'EXAM_RESULT' && <TableHead>Score &amp; Rank</TableHead>}
                    {(category === 'FINE' || category === 'COMPLAIN') &&
                      fineComplaintSource === 'RECORDED' && <TableHead>Details</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {activeRows.map((row) => {
                    const checked = selectedSet.has(row.studentId);
                    return (
                      <TableRow
                        key={row.studentId}
                        className={checked ? 'bg-primary-subtle/30' : undefined}
                      >
                        <TableCell>
                          <Checkbox
                            aria-label={`Select ${row.studentName}`}
                            checked={checked}
                            onChange={() => toggleStudent(row)}
                          />
                        </TableCell>
                        <TableCell>
                          <div className="font-medium text-foreground">{row.studentName}</div>
                          <div className="numeric text-xs text-muted-foreground">
                            {row.enrollmentNumber}
                          </div>
                        </TableCell>
                        <TableCell>
                          {row.batchName ? (
                            <Badge variant="outline">{row.batchName}</Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {row.hasValidPhone ? (
                              <Badge variant="success" className="numeric gap-1 text-[11px]">
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                +{row.normalizedPhone}
                              </Badge>
                            ) : (
                              <Badge variant="warning" className="gap-1 text-[11px]">
                                <AlertCircle className="h-3 w-3" aria-hidden="true" />
                                {row.rawPhone ? `Invalid (${row.rawPhone})` : 'Missing Phone'}
                              </Badge>
                            )}
                            {row.parentRelation && row.parentRelation !== 'None' && (
                              <span className="text-[11px] text-muted-foreground">
                                {row.parentRelation}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        {category === 'EXAM_RESULT' && (
                          <TableCell>
                            {(() => {
                              const exRow = row as WhatsappExamResultCandidateDto;
                              return (
                                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                  <span className="numeric font-semibold text-foreground">
                                    {exRow.marksSummary}
                                  </span>
                                  <Badge variant="info" className="numeric">
                                    {exRow.percentage}%
                                  </Badge>
                                  <Badge variant="primary" className="numeric">
                                    Rank #{exRow.rank}
                                  </Badge>
                                </div>
                              );
                            })()}
                          </TableCell>
                        )}
                        {(category === 'FINE' || category === 'COMPLAIN') &&
                          fineComplaintSource === 'RECORDED' && (
                            <TableCell>
                              {(() => {
                                const fcRow = row as WhatsappFineComplaintCandidateDto;
                                return (
                                  <div className="max-w-xs space-y-0.5 text-xs">
                                    <div className="flex items-center gap-1.5 font-medium text-foreground">
                                      <span>{fcRow.title}</span>
                                      {fcRow.type === 'FINE' && (
                                        <Badge variant="warning" className="numeric">
                                          {formatCurrencyFromPaise(fcRow.fineAmountPaise)}
                                        </Badge>
                                      )}
                                    </div>
                                    <p className="truncate text-muted-foreground">
                                      {fcRow.description}
                                    </p>
                                  </div>
                                );
                              })()}
                            </TableCell>
                          )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </div>

          {/* Sticky Dispatch Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/35 px-4 py-3">
            <div className="text-sm text-muted-foreground">
              <span className="numeric font-semibold text-foreground">{selectedIds.length}</span>{' '}
              student{selectedIds.length === 1 ? '' : 's'} selected for{' '}
              <span className="font-medium text-foreground">
                {TEMPLATE_DEFAULTS_MAP.get(category)?.label}
              </span>
              .
            </div>
            <Button
              type="button"
              disabled={!canOpenPreview}
              onClick={() => setPreviewOpen(true)}
            >
              {isLoadingRows ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" aria-hidden="true" />
              )}
              Preview &amp; Send WhatsApp ({selectedIds.length})
            </Button>
          </div>
        </CardContent>
      </Card>

      <WhatsappPreviewModal
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        category={category}
        studentIds={selectedIds}
        context={dispatchContext}
        onDispatched={(res) => {
          setSelectedIds([]);
          setSelectedFineRecords(new Map());
          onDispatched?.(res);
        }}
      />
    </div>
  );
}
