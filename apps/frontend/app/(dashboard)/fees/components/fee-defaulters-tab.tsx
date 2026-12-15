'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Copy,
  FileEdit,
  History,
  MessageSquare,
  Send,
} from 'lucide-react';
import {
  type WhatsappCategory,
  type WhatsappLogsListResponseDto,
  type WhatsappProviderMode,
  type WhatsappTemplateDto,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAuthStore } from '@/store/auth-store';
import { WhatsappPreviewModal } from '@/components/whatsapp/WhatsappPreviewModal';
import { WhatsappTemplateEditor } from '@/components/whatsapp/WhatsappTemplateEditor';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { TableSkeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

export interface DefaulterGuardianLike {
  id?: string;
  name?: string | null;
  relationship?: string | null;
  phone?: string | null;
  isPrimary?: boolean | null;
}

export interface FeeDefaulterStudent {
  id: string;
  firstName: string;
  lastName: string;
  enrollmentNumber?: string | null;
  rollNumber?: string | null;
  academicLevel?: string | null;
  phone?: string | null;
  emergencyContactPhone?: string | null;
  branch?: {
    id: string;
    name: string;
    receiptDisplayName?: string | null;
    academicLevel?: string | null;
  } | null;
  guardians?: DefaulterGuardianLike[];
  sessionId?: string | null;
  session?: { id: string; name: string; isCurrent?: boolean } | null;
  feeInstallments: Array<{
    id: string;
    amountDue: number;
    amountPaid: number;
    dueDate: string;
    status: string;
  }>;
  hasPreviousSessionDues?: boolean;
  previousSessionDueAmount?: number;
  previousSessionDueBreakdown?: Array<{
    sessionId: string | null;
    sessionName: string;
    pendingAmount: number;
    overdueCount: number;
  }>;
  currentSessionDueAmount?: number;
  totalCombinedDueAmount?: number;
  remainingHostelMessTillPresentMonth?: number;
  remainingOtherFeeTillPresentMonth?: number;
  isCarryoverDefaulter?: boolean;
  overdueAmount?: number;
  overdueCount?: number;
  earliestOverdueDate?: string | null;
}

interface FeeDefaultersTabProps {
  defaulters: FeeDefaulterStudent[];
  sessionFilter: string;
  copiedStudentId: string | null;
  onCopyReminder: (
    student: FeeDefaulterStudent,
    totalDue: number,
    earliestDueDate: Date | null,
  ) => void;
}

type DefaulterSubView = 'CURRENT' | 'PREVIOUS' | 'ALL';

function summarizeQuick(student: FeeDefaulterStudent) {
  let totalDue = 0;
  let totalPaid = 0;
  let overdueAmount = 0;
  let overdueCount = 0;
  let earliestOverdueDate: Date | null = null;

  for (const inst of student.feeInstallments ?? []) {
    if (inst.status === 'WAIVED') continue;
    totalDue += inst.amountDue;
    totalPaid += inst.amountPaid;
    if (inst.status === 'OVERDUE') {
      overdueCount += 1;
      overdueAmount += Math.max(0, inst.amountDue - inst.amountPaid);
      if (inst.dueDate) {
        const d = new Date(inst.dueDate);
        if (!earliestOverdueDate || d < earliestOverdueDate) {
          earliestOverdueDate = d;
        }
      }
    }
  }

  return {
    balance: Math.max(0, totalDue - totalPaid),
    overdueAmount,
    overdueCount,
    earliestOverdueDate,
  };
}

function resolveBestDisplayPhone(student: FeeDefaulterStudent): {
  phone: string | null;
  label: string | null;
} {
  const guardians = Array.isArray(student.guardians) ? student.guardians : [];
  const sorted = [...guardians].sort((a, b) => {
    const score = (g: DefaulterGuardianLike) => {
      if (/father/i.test(g.relationship ?? '')) return 0;
      if (/mother/i.test(g.relationship ?? '')) return 1;
      if (g.isPrimary) return 2;
      return 3;
    };
    return score(a) - score(b);
  });

  for (const g of sorted) {
    if (g.phone?.trim()) {
      return {
        phone: g.phone.trim(),
        label: g.relationship?.trim() || 'Guardian',
      };
    }
  }
  if (student.emergencyContactPhone?.trim()) {
    return { phone: student.emergencyContactPhone.trim(), label: 'Emergency' };
  }
  if (student.phone?.trim()) {
    return { phone: student.phone.trim(), label: 'Primary' };
  }
  return { phone: null, label: null };
}

export function FeeDefaultersTab({
  defaulters,
  sessionFilter,
  copiedStudentId,
  onCopyReminder,
}: FeeDefaultersTabProps) {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const userRole = useAuthStore((s) => s.user?.role);
  const canEditTemplates = userRole === 'SUPER_ADMIN' || userRole === 'BRANCH_ADMIN';

  const [subView, setSubView] = useState<DefaulterSubView>('CURRENT');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [previewState, setPreviewState] = useState<{
    open: boolean;
    category: 'FEE_DEFAULTER' | 'PREVIOUS_FEE_DEFAULTER';
    studentIds: string[];
  }>({ open: false, category: 'FEE_DEFAULTER', studentIds: [] });
  const [templateModalOpen, setTemplateModalOpen] = useState(false);

  const currentDefaulters = useMemo(
    () =>
      defaulters.filter((s) => {
        const q = summarizeQuick(s);
        return (s.currentSessionDueAmount ?? 0) > 0 || (s.overdueCount ?? q.overdueCount) > 0;
      }),
    [defaulters],
  );

  const previousDefaulters = useMemo(
    () =>
      defaulters.filter(
        (s) => Boolean(s.hasPreviousSessionDues) && (s.previousSessionDueAmount ?? 0) > 0,
      ),
    [defaulters],
  );

  const visibleRows = useMemo(() => {
    if (subView === 'CURRENT') return currentDefaulters;
    if (subView === 'PREVIOUS') return previousDefaulters;
    return defaulters;
  }, [subView, currentDefaulters, previousDefaulters, defaulters]);

  const activeCategory: 'FEE_DEFAULTER' | 'PREVIOUS_FEE_DEFAULTER' =
    subView === 'PREVIOUS' ? 'PREVIOUS_FEE_DEFAULTER' : 'FEE_DEFAULTER';

  const visibleIdSet = useMemo(() => new Set(visibleRows.map((r) => r.id)), [visibleRows]);
  const effectiveSelectedIds = useMemo(
    () => selectedIds.filter((id) => visibleIdSet.has(id)),
    [selectedIds, visibleIdSet],
  );
  const isAllSelected =
    visibleRows.length > 0 && visibleRows.every((r) => effectiveSelectedIds.includes(r.id));

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds([]);
      return;
    }
    setSelectedIds(visibleRows.map((r) => r.id));
  };

  const toggleRow = (studentId: string) => {
    setSelectedIds((prev) =>
      prev.includes(studentId)
        ? prev.filter((id) => id !== studentId)
        : [...prev, studentId],
    );
  };

  const handleBulkSend = (forcedCategory?: 'FEE_DEFAULTER' | 'PREVIOUS_FEE_DEFAULTER') => {
    if (effectiveSelectedIds.length === 0) return;
    setPreviewState({
      open: true,
      category: forcedCategory ?? activeCategory,
      studentIds: effectiveSelectedIds,
    });
  };

  const handleSingleSend = (
    student: FeeDefaulterStudent,
    forcedCategory?: 'FEE_DEFAULTER' | 'PREVIOUS_FEE_DEFAULTER',
  ) => {
    const inferredCategory: 'FEE_DEFAULTER' | 'PREVIOUS_FEE_DEFAULTER' =
      forcedCategory ??
      (subView === 'PREVIOUS' ||
      (subView === 'ALL' &&
        Boolean(student.hasPreviousSessionDues) &&
        (student.previousSessionDueAmount ?? 0) > 0 &&
        (student.overdueCount ?? 0) === 0)
        ? 'PREVIOUS_FEE_DEFAULTER'
        : 'FEE_DEFAULTER');

    setPreviewState({
      open: true,
      category: inferredCategory,
      studentIds: [student.id],
    });
  };

  // Lazy load Fee templates ONLY when the Edit Fee Template modal opens
  const {
    data: allTemplates = [],
    isLoading: loadingTemplates,
    isError: templatesError,
    refetch: refetchTemplates,
  } = useQuery<WhatsappTemplateDto[]>({
    queryKey: ['whatsapp-templates', activeBranchId],
    queryFn: async () => {
      const res = await apiClient.get<WhatsappTemplateDto[]>('/whatsapp/templates', {
        params: { branchId: activeBranchId },
      });
      return res.data;
    },
    enabled: Boolean(templateModalOpen && activeBranchId),
    staleTime: 60 * 1000,
  });

  const { data: logsProbe } = useQuery<WhatsappLogsListResponseDto>({
    queryKey: ['whatsapp-logs', activeBranchId, 'probe'],
    queryFn: async () => {
      const res = await apiClient.get<WhatsappLogsListResponseDto>('/whatsapp/logs', {
        params: { branchId: activeBranchId, page: 1, limit: 1 },
      });
      return res.data;
    },
    enabled: Boolean(templateModalOpen && activeBranchId),
    staleTime: 60 * 1000,
  });

  const feeTemplates = useMemo(
    () =>
      allTemplates.filter(
        (t) =>
          t.category === ('FEE_DEFAULTER' as WhatsappCategory) ||
          t.category === ('PREVIOUS_FEE_DEFAULTER' as WhatsappCategory),
      ),
    [allTemplates],
  );

  const providerMode: WhatsappProviderMode = logsProbe?.providerMode ?? 'MOCK';

  return (
    <>
      <Card className="overflow-hidden border-rose-500/25">
        <CardHeader className="space-y-4 border-b border-border bg-rose-500/5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base text-rose-700 dark:text-rose-300">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                Overdue &amp; Carryover Defaulters Queue
              </CardTitle>
              <CardDescription>
                Select students to dispatch targeted fee reminder WhatsApp messages or customize fee alert templates.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setTemplateModalOpen(true)}
              >
                <FileEdit className="h-3.5 w-3.5" aria-hidden="true" />
                Edit Fee Template
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={effectiveSelectedIds.length === 0}
                onClick={() => handleBulkSend(activeCategory)}
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Send WhatsApp Reminder ({effectiveSelectedIds.length})
              </Button>
            </div>
          </div>

          {/* View Switcher: Current Defaulters vs Previous Session Carryover Defaulters vs All */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap rounded-lg border border-border bg-card p-1">
              <button
                type="button"
                onClick={() => {
                  setSubView('CURRENT');
                  setSelectedIds([]);
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                  subView === 'CURRENT'
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span>Current Fee Defaulters</span>
                <span className="numeric rounded bg-background/20 px-1.5 py-0.5 text-[10px]">
                  {currentDefaulters.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSubView('PREVIOUS');
                  setSelectedIds([]);
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                  subView === 'PREVIOUS'
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Previous Session / Carryover</span>
                <span className="numeric rounded bg-background/20 px-1.5 py-0.5 text-[10px]">
                  {previousDefaulters.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSubView('ALL');
                  setSelectedIds([]);
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                  subView === 'ALL'
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span>All Combined</span>
                <span className="numeric rounded bg-background/20 px-1.5 py-0.5 text-[10px]">
                  {defaulters.length}
                </span>
              </button>
            </div>

            <Badge variant="outline" className="text-[11px]">
              Bulk template:{' '}
              <span className="ml-1 font-semibold text-foreground">
                {subView === 'PREVIOUS' ? 'PREVIOUS_FEE_DEFAULTER' : 'FEE_DEFAULTER'}
              </span>
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {visibleRows.length === 0 ? (
            <EmptyState
              type="fees"
              title={
                subView === 'PREVIOUS'
                  ? 'Zero previous session carryover dues'
                  : 'Zero overdue accounts'
              }
              description={
                subView === 'PREVIOUS'
                  ? 'No students currently carry unpaid balances from prior academic sessions.'
                  : 'All billed student installments for this view are up to date.'
              }
            />
          ) : (
            <Table aria-label="Overdue student accounts">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label="Select all defaulters"
                      checked={isAllSelected}
                      onChange={toggleSelectAll}
                    />
                  </TableHead>
                  <TableHead>Student</TableHead>
                  <TableHead>Parent Phone</TableHead>
                  <TableHead>Earliest Due</TableHead>
                  <TableHead className="text-right">
                    {subView === 'PREVIOUS' ? 'Carryover / Total Due' : 'Overdue Balance'}
                  </TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.map((student) => {
                  const summary = summarizeQuick(student);
                  const isCopied = copiedStudentId === student.id;
                  const initials = `${student.firstName.charAt(0)}${student.lastName.charAt(0)}`.toUpperCase();
                  const prevDueAmount = student.previousSessionDueAmount ?? 0;
                  const overdueAmount =
                    student.overdueAmount ?? summary.overdueAmount ?? 0;
                  const totalDueForDefaulter =
                    student.totalCombinedDueAmount ??
                    Math.max(overdueAmount, summary.balance, prevDueAmount);
                  const overdueCount =
                    student.overdueCount ?? summary.overdueCount ?? 0;
                  const earliestOverdue = student.earliestOverdueDate
                    ? new Date(student.earliestOverdueDate)
                    : summary.earliestOverdueDate;
                  const contact = resolveBestDisplayPhone(student);
                  const checked = effectiveSelectedIds.includes(student.id);

                  return (
                    <TableRow
                      key={student.id}
                      className={checked ? 'bg-primary-subtle/25' : undefined}
                    >
                      <TableCell>
                        <Checkbox
                          aria-label={`Select ${student.firstName} ${student.lastName}`}
                          checked={checked}
                          onChange={() => toggleRow(student.id)}
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8 rounded-lg border border-rose-500/25">
                            <AvatarFallback className="rounded-lg bg-rose-500/10 text-xs font-semibold text-rose-700 dark:text-rose-300">
                              {initials}
                            </AvatarFallback>
                          </Avatar>
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
                              <span>
                                {student.firstName} {student.lastName}
                              </span>
                              {student.rollNumber && (
                                <Badge variant="outline" className="numeric px-1.5 py-0 text-[10px]">
                                  Roll {student.rollNumber}
                                </Badge>
                              )}
                              {student.branch?.name && (
                                <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                                  {student.branch.receiptDisplayName || student.branch.name}
                                  {(student.academicLevel || student.branch.academicLevel) === 'JUNIOR'
                                    ? ' · Jr'
                                    : (student.academicLevel || student.branch.academicLevel) === 'SENIOR'
                                      ? ' · Sr'
                                      : ''}
                                </Badge>
                              )}
                              {student.session?.name && (
                                <Badge variant="outline" className="numeric px-1.5 py-0 text-[10px]">
                                  {student.session.name}
                                </Badge>
                              )}
                            </div>
                            <div className="numeric text-xs text-muted-foreground">
                              {overdueCount > 0
                                ? `${overdueCount} overdue ${overdueCount === 1 ? 'installment' : 'installments'}`
                                : 'Prior session pending balance'}
                            </div>
                            {student.hasPreviousSessionDues && prevDueAmount > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {(student.previousSessionDueBreakdown?.length
                                  ? student.previousSessionDueBreakdown
                                  : [
                                      {
                                        sessionId: null,
                                        sessionName: 'Prior Session',
                                        pendingAmount: prevDueAmount,
                                        overdueCount: 0,
                                      },
                                    ]
                                ).map((item) => (
                                  <Badge
                                    key={`${student.id}-${item.sessionName}`}
                                    variant="warning"
                                    className="numeric border-rose-500/35 bg-rose-500/10 px-1.5 py-0 text-[10px] text-rose-700 dark:text-rose-300"
                                  >
                                    Prev. Session Due ({item.sessionName}):{' '}
                                    {formatCurrencyFromPaise(item.pendingAmount)}
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="numeric text-sm text-muted-foreground">
                        {contact.phone ? (
                          <div>
                            <div className="font-medium text-foreground">{contact.phone}</div>
                            {contact.label && (
                              <div className="text-[11px] text-muted-foreground">
                                {contact.label}
                              </div>
                            )}
                          </div>
                        ) : (
                          'N/A'
                        )}
                      </TableCell>
                      <TableCell className="numeric text-xs text-muted-foreground">
                        {earliestOverdue
                          ? earliestOverdue.toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })
                          : 'N/A'}
                      </TableCell>
                      <TableCell className="numeric text-right font-bold text-rose-700 dark:text-rose-400">
                        <div>{formatCurrencyFromPaise(totalDueForDefaulter)}</div>
                        {prevDueAmount > 0 && overdueAmount > 0 && totalDueForDefaulter > prevDueAmount && (
                          <div className="text-[11px] font-normal text-muted-foreground">
                            Overdue: {formatCurrencyFromPaise(overdueAmount)}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            title={
                              subView === 'PREVIOUS'
                                ? 'Send Previous Session Carryover WhatsApp Reminder'
                                : 'Send WhatsApp Fee Reminder'
                            }
                            aria-label={`Send WhatsApp reminder to ${student.firstName} ${student.lastName}`}
                            onClick={() => handleSingleSend(student)}
                            className="border-emerald-500/30 text-emerald-700 hover:bg-emerald-500/10 hover:text-emerald-800 dark:text-emerald-300"
                          >
                            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              onCopyReminder(
                                student,
                                totalDueForDefaulter,
                                earliestOverdue,
                              )
                            }
                          >
                            {isCopied ? (
                              <>
                                <Check
                                  className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                                  aria-hidden="true"
                                />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                Copy
                              </>
                            )}
                          </Button>
                          <Button size="sm" asChild>
                            <Link href={`/fees/${student.id}`}>
                              Collect
                              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </Link>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Pre-Send Preview & Confirmation Modal */}
      <WhatsappPreviewModal
        open={previewState.open}
        onOpenChange={(open) => setPreviewState((prev) => ({ ...prev, open }))}
        category={previewState.category}
        studentIds={previewState.studentIds}
        context={{
          ...(sessionFilter !== 'ALL' ? { sessionId: sessionFilter } : {}),
        }}
        onDispatched={() => {
          setSelectedIds([]);
        }}
      />

      {/* Inline Fee Template Editor Modal (Strictly Fee Defaulter + Previous Fee Defaulter) */}
      <Dialog open={templateModalOpen} onOpenChange={setTemplateModalOpen}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageSquare className="h-5 w-5 text-primary" aria-hidden="true" />
              Fee Defaulter WhatsApp Templates
            </DialogTitle>
            <DialogDescription>
              Edit or preview the Fee Defaulter and Previous Session Carryover WhatsApp reminders directly from the Fees workspace.
            </DialogDescription>
          </DialogHeader>

          {loadingTemplates ? (
            <TableSkeleton rows={4} columns={2} />
          ) : templatesError ? (
            <EmptyState type="error" retry={refetchTemplates} />
          ) : (
            <div className="space-y-4">
              {feeTemplates.map((tpl) => (
                <WhatsappTemplateEditor
                  key={tpl.id}
                  template={tpl}
                  providerMode={providerMode}
                  canEdit={canEditTemplates}
                />
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
