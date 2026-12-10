'use client';

import { useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Activity,
  Download,
  Eye,
  Lock,
  Search,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { AUDIT_MODULES } from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { useAuthStore } from '@/store/auth-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { KpiCardSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface AuditLogEntry {
  id: string;
  createdAt: string;
  branchId: string | null;
  branchName: string | null;
  actorName: string | null;
  actorRole: string | null;
  module: string | null;
  action: string;
  entity: string;
  entityId: string;
  studentId?: string | null;
  summary: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  oldData: unknown;
  newData: unknown;
  metadata: unknown;
  user?: { name: string | null; email: string | null } | null;
  branch?: { id: string; name: string; code: string | null } | null;
  student?: {
    id: string;
    firstName: string;
    lastName: string;
    enrollmentNumber: string;
  } | null;
}

interface AuditLogsResponse {
  data: AuditLogEntry[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  summary: {
    totalEvents: number;
    todayEvents: number;
    securityEvents: number;
    activeActors: number;
  };
}

interface BranchOption {
  id: string;
  name: string;
  code: string | null;
}

const AUDIT_ACTIONS = [
  'CREATE',
  'UPDATE',
  'PAYMENT',
  'ISSUE',
  'NO_DUES_CERTIFICATE_GENERATED',
  'DELETE',
  'EXPORT',
  'LOGIN',
  'LOGOUT',
  'PASSWORD_CHANGE',
  'SECURITY',
] as const;

interface AuditFieldChange {
  field: string;
  label: string;
  before: unknown;
  after: unknown;
}

function safeParseAuditObj(val: unknown): Record<string, unknown> | null {
  if (!val) return null;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return typeof parsed === 'object' && parsed !== null ? parsed : { value: parsed };
    } catch {
      return { raw: val };
    }
  }
  if (typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return null;
}

function formatDiffVal(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

function extractAuditChanges(row: AuditLogEntry): AuditFieldChange[] {
  const metaObj = safeParseAuditObj(row.metadata);
  const newObj = safeParseAuditObj(row.newData);
  const oldObj = safeParseAuditObj(row.oldData);

  const explicit = metaObj?.changes ?? newObj?.changes;
  if (Array.isArray(explicit) && explicit.length > 0) {
    return explicit.filter(
      (item): item is AuditFieldChange =>
        Boolean(item && typeof item === 'object' && 'label' in item),
    );
  }

  if (oldObj && newObj) {
    const oldMap = new Map<string, unknown>(Object.entries(oldObj));
    const newMap = new Map<string, unknown>(Object.entries(newObj));
    const keys = Array.from(new Set([...oldMap.keys(), ...newMap.keys()])).filter(
      (k) => k !== 'changes',
    );
    const changes: AuditFieldChange[] = [];
    for (const key of keys) {
      const prevVal = oldMap.get(key);
      const nextVal = newMap.get(key);
      if (JSON.stringify(prevVal) !== JSON.stringify(nextVal)) {
        changes.push({
          field: key,
          label: key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()),
          before: prevVal,
          after: nextVal,
        });
      }
    }
    return changes;
  }

  return [];
}

function extractAuditFinancials(row: AuditLogEntry) {
  const metaObj = safeParseAuditObj(row.metadata);
  const newObj = safeParseAuditObj(row.newData);
  const merged = { ...(newObj ?? {}), ...(metaObj ?? {}) };

  return {
    collectedAmount: typeof merged.collectedAmount === 'number' ? merged.collectedAmount : null,
    requiredAmount:
      typeof merged.requiredAmount === 'number'
        ? merged.requiredAmount
        : typeof merged.totalRequiredAmount === 'number'
          ? merged.totalRequiredAmount
          : null,
    remainingDue: typeof merged.remainingDue === 'number' ? merged.remainingDue : null,
    fineAmount: typeof merged.fineAmount === 'number' ? merged.fineAmount : null,
    paymentMethod: typeof merged.paymentMethod === 'string' ? merged.paymentMethod : null,
  };
}

function getActionBadgeVariant(
  action: string,
): 'success' | 'info' | 'destructive' | 'warning' | 'secondary' {
  switch (action) {
    case 'CREATE':
    case 'PAYMENT':
      return 'success';
    case 'DELETE':
    case 'SECURITY':
      return 'destructive';
    case 'EXPORT':
    case 'PASSWORD_CHANGE':
    case 'ISSUE':
      return 'warning';
    case 'LOGIN':
    case 'UPDATE':
    case 'NO_DUES_CERTIFICATE_GENERATED':
      return 'info';
    default:
      return 'secondary';
  }
}

export function AuditLogsTab({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);

  const [targetBranchId, setTargetBranchId] = useState<string>(isSuperAdmin ? 'ALL' : 'OWN');
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const { data: branches = [] } = useQuery<BranchOption[]>({
    queryKey: ['audit-branches'],
    queryFn: async () => (await apiClient.get<BranchOption[]>('/branches')).data,
    enabled: isSuperAdmin,
    staleTime: 5 * 60 * 1000,
  });

  const queryParams = {
    ...(isSuperAdmin ? { targetBranchId } : {}),
    ...(moduleFilter !== 'ALL' ? { module: moduleFilter } : {}),
    ...(actionFilter !== 'ALL' ? { action: actionFilter } : {}),
    ...(fromDate ? { fromDate } : {}),
    ...(toDate ? { toDate } : {}),
    ...(search.trim() ? { search: search.trim() } : {}),
    page,
    limit: 25,
  };

  const { data, isLoading, isError, refetch } = useQuery<AuditLogsResponse>({
    queryKey: [
      'audit-logs',
      activeBranchId,
      targetBranchId,
      moduleFilter,
      actionFilter,
      fromDate,
      toDate,
      search,
      page,
    ],
    queryFn: async () =>
      (await apiClient.get<AuditLogsResponse>('/audit-logs', { params: queryParams })).data,
    enabled: Boolean(activeBranchId || isSuperAdmin),
    placeholderData: keepPreviousData,
  });

  const handleExportCsv = async () => {
    try {
      setIsExporting(true);
      const res = await apiClient.get('/audit-logs/export', {
        params: {
          ...(isSuperAdmin ? { targetBranchId } : {}),
          ...(moduleFilter !== 'ALL' ? { module: moduleFilter } : {}),
          ...(actionFilter !== 'ALL' ? { action: actionFilter } : {}),
          ...(fromDate ? { fromDate } : {}),
          ...(toDate ? { toDate } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
        },
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `nkc-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Audit log CSV exported.');
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Failed to export audit logs CSV.'));
    } finally {
      setIsExporting(false);
    }
  };

  const logs = data?.data ?? [];
  const meta = data?.meta ?? { page: 1, limit: 25, total: 0, totalPages: 1 };
  const summary = data?.summary ?? {
    totalEvents: 0,
    todayEvents: 0,
    securityEvents: 0,
    activeActors: 0,
  };

  const hasFilters =
    moduleFilter !== 'ALL' ||
    actionFilter !== 'ALL' ||
    fromDate !== '' ||
    toDate !== '' ||
    search.trim() !== '' ||
    (isSuperAdmin && targetBranchId !== 'ALL');

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      {isLoading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCardSkeleton count={4} />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Matching Events
              </CardTitle>
              <Activity className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="numeric text-2xl font-bold">{summary.totalEvents}</div>
              <p className="text-xs text-muted-foreground">Across selected filters</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Events Today (UTC)
              </CardTitle>
              <Activity className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="numeric text-2xl font-bold text-primary">{summary.todayEvents}</div>
              <p className="text-xs text-muted-foreground">Recorded since midnight</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Security &amp; Deletions
              </CardTitle>
              <ShieldAlert className="h-4 w-4 text-destructive" />
            </CardHeader>
            <CardContent>
              <div className="numeric text-2xl font-bold text-destructive">
                {summary.securityEvents}
              </div>
              <p className="text-xs text-muted-foreground">Denied auth &amp; delete actions</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Active Actors
              </CardTitle>
              <Users className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="numeric text-2xl font-bold">{summary.activeActors}</div>
              <p className="text-xs text-muted-foreground">Distinct staff accounts logged</p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Toolbar */}
      <Card>
        <CardContent className="space-y-3 pt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {isSuperAdmin ? (
              <Select
                value={targetBranchId}
                onValueChange={(v) => {
                  setTargetBranchId(v);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-[220px]">
                  <SelectValue placeholder="Branch Scope" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Branches (Global View)</SelectItem>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                      {b.code ? ` (${b.code})` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Badge variant="outline" className="gap-1.5 py-1.5 text-xs">
                <Lock className="h-3.5 w-3.5 text-primary" />
                Assigned Branch Logs Only (RLS Enforced)
              </Badge>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              isLoading={isExporting}
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              Export CSV
            </Button>
          </div>

          <div className="grid gap-2 md:grid-cols-5">
            <div className="relative md:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search summary, actor, entity ID..."
                className="pl-9"
              />
            </div>

            <Select
              value={moduleFilter}
              onValueChange={(v) => {
                setModuleFilter(v);
                setPage(1);
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="All Modules" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Modules</SelectItem>
                {AUDIT_MODULES.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={actionFilter}
              onValueChange={(v) => {
                setActionFilter(v);
                setPage(1);
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="All Actions" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Actions</SelectItem>
                {AUDIT_ACTIONS.map((a) => (
                  <SelectItem key={a} value={a}>
                    {a}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                aria-label="From date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
                className="text-xs"
              />
              <Input
                type="date"
                aria-label="To date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPage(1);
                }}
                className="text-xs"
              />
              {hasFilters ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setModuleFilter('ALL');
                    setActionFilter('ALL');
                    setFromDate('');
                    setToDate('');
                    setSearch('');
                    if (isSuperAdmin) setTargetBranchId('ALL');
                    setPage(1);
                  }}
                  title="Clear filters"
                >
                  <X className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Logs Table */}
      <Card>
        <CardContent className="p-0">
          {isLoading && !data ? (
            <div className="p-6">
              <TableSkeleton rows={6} columns={7} />
            </div>
          ) : isError ? (
            <EmptyState
              type="error"
              title="Unable to load audit logs"
              description="Retry loading branch activity events."
              retry={refetch}
            />
          ) : logs.length === 0 ? (
            <EmptyState
              title="No matching activity logs"
              description="Mutations across admissions, students, fees, employees, and settings are recorded automatically."
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Timestamp</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Module</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Summary</TableHead>
                    <TableHead className="text-right">Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="numeric whitespace-nowrap text-xs text-muted-foreground">
                        {new Date(row.createdAt).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </TableCell>
                      <TableCell className="text-xs">
                        <Badge variant="outline">
                          {row.branch?.name ?? row.branchName ?? 'Global'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="text-xs font-medium text-foreground">
                          {row.actorName ?? row.user?.name ?? row.user?.email ?? 'System'}
                        </div>
                        {row.actorRole ? (
                          <div className="text-[10px] text-muted-foreground">{row.actorRole}</div>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="text-[10px]">
                          {row.module ?? 'SYSTEM'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={getActionBadgeVariant(row.action)} className="text-[10px]">
                          {row.action}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-sm text-xs">
                        <p className="line-clamp-2 text-foreground">
                          {row.summary ?? `${row.action} ${row.entity}`}
                        </p>
                        {row.student && (
                          <Link
                            href={`/students/${row.student.id}`}
                            className="mt-1 inline-flex items-center gap-1 rounded border border-primary/25 bg-primary-subtle px-1.5 py-0.5 text-[10px] font-medium text-primary hover:underline"
                          >
                            {row.student.firstName} {row.student.lastName} ({row.student.enrollmentNumber})
                          </Link>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setSelectedLog(row)}
                          title="Inspect audit payload"
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              {meta.totalPages > 1 ? (
                <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
                  <span className="numeric">
                    Page {meta.page} of {meta.totalPages} ({meta.total} events)
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page >= meta.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      {/* Details Modal */}
      <Dialog open={!!selectedLog} onOpenChange={(open) => (!open ? setSelectedLog(null) : null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Audit Event Inspection</DialogTitle>
            <DialogDescription>
              Sensitive credentials and tokens are automatically redacted before storage.
            </DialogDescription>
          </DialogHeader>
          {selectedLog ? (() => {
            const fieldChanges = extractAuditChanges(selectedLog);
            const financials = extractAuditFinancials(selectedLog);
            const parsedOld = safeParseAuditObj(selectedLog.oldData);
            const parsedNew = safeParseAuditObj(selectedLog.newData);

            return (
              <div className="space-y-4 text-xs">
                <div className="grid gap-2.5 rounded-lg border border-border bg-muted/40 p-3 sm:grid-cols-2">
                  <div>
                    <span className="text-muted-foreground">Actor:</span>{' '}
                    <span className="font-medium text-foreground">
                      {selectedLog.actorName ?? selectedLog.user?.name ?? selectedLog.user?.email ?? 'System'}
                      {selectedLog.actorRole ? ` (${selectedLog.actorRole})` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Timestamp:</span>{' '}
                    <span className="numeric font-mono text-foreground">
                      {new Date(selectedLog.createdAt).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Branch:</span>{' '}
                    <span className="font-medium text-foreground">
                      {selectedLog.branch?.name ?? selectedLog.branchName ?? 'Global'}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">IP Address:</span>{' '}
                    <span className="numeric font-mono text-foreground">{selectedLog.ipAddress || '—'}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Entity:</span>{' '}
                    <span className="font-medium text-foreground">
                      {selectedLog.entity} ({selectedLog.entityId})
                    </span>
                  </div>
                  {selectedLog.student && (
                    <div>
                      <span className="text-muted-foreground">Linked Student:</span>{' '}
                      <Link
                        href={`/students/${selectedLog.student.id}`}
                        className="font-semibold text-primary hover:underline"
                      >
                        {selectedLog.student.firstName} {selectedLog.student.lastName} (
                        {selectedLog.student.enrollmentNumber})
                      </Link>
                    </div>
                  )}
                </div>

                <div>
                  <p className="mb-1 font-semibold text-foreground">Summary</p>
                  <p className="rounded-lg border border-border bg-card p-2.5 text-foreground">
                    {selectedLog.summary ?? `${selectedLog.action} ${selectedLog.entity}`}
                  </p>
                </div>

                {(financials.collectedAmount !== null ||
                  financials.requiredAmount !== null ||
                  financials.fineAmount !== null) && (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {financials.collectedAmount !== null && (
                      <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-2.5">
                        <p className="text-[10px] font-semibold uppercase text-emerald-800 dark:text-emerald-300">
                          Collected Amount
                        </p>
                        <p className="numeric mt-0.5 text-sm font-bold text-foreground">
                          {formatCurrencyFromPaise(financials.collectedAmount)}
                        </p>
                      </div>
                    )}
                    {financials.requiredAmount !== null && (
                      <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                        <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                          Required Fee
                        </p>
                        <p className="numeric mt-0.5 text-sm font-bold text-foreground">
                          {formatCurrencyFromPaise(financials.requiredAmount)}
                        </p>
                      </div>
                    )}
                    {financials.remainingDue !== null && (
                      <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-2.5">
                        <p className="text-[10px] font-semibold uppercase text-amber-800 dark:text-amber-300">
                          Remaining Due
                        </p>
                        <p className="numeric mt-0.5 text-sm font-bold text-foreground">
                          {formatCurrencyFromPaise(financials.remainingDue)}
                        </p>
                      </div>
                    )}
                    {financials.fineAmount !== null && financials.fineAmount > 0 && (
                      <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-2.5">
                        <p className="text-[10px] font-semibold uppercase text-amber-800 dark:text-amber-300">
                          Fine Amount
                        </p>
                        <p className="numeric mt-0.5 text-sm font-bold text-foreground">
                          {formatCurrencyFromPaise(financials.fineAmount)}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {fieldChanges.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="font-semibold text-foreground">Field Changes (Before → After)</p>
                    <div className="overflow-hidden rounded-lg border border-border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Field</TableHead>
                            <TableHead>Before</TableHead>
                            <TableHead>After</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {fieldChanges.map((ch) => (
                            <TableRow key={ch.field}>
                              <TableCell className="font-medium text-foreground">{ch.label}</TableCell>
                              <TableCell className="text-muted-foreground">
                                {formatDiffVal(ch.before)}
                              </TableCell>
                              <TableCell className="font-medium text-emerald-700 dark:text-emerald-400">
                                {formatDiffVal(ch.after)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                )}

                {Boolean(parsedOld || parsedNew || selectedLog.metadata) && (
                  <details className="rounded-lg border border-border bg-muted/25 p-3">
                    <summary className="cursor-pointer font-semibold text-muted-foreground">
                      Raw Sanitized Payload &amp; Metadata
                    </summary>
                    <div className="mt-3 space-y-3">
                      {parsedOld ? (
                        <div>
                          <p className="mb-1 font-semibold text-foreground">Before Snapshot</p>
                          <pre className="max-h-48 overflow-auto rounded-lg border border-border bg-muted/40 p-3 font-mono text-[11px]">
                            {JSON.stringify(parsedOld, null, 2)}
                          </pre>
                        </div>
                      ) : null}
                      {parsedNew ? (
                        <div>
                          <p className="mb-1 font-semibold text-foreground">After Snapshot</p>
                          <pre className="max-h-60 overflow-auto rounded-lg border border-border bg-muted/40 p-3 font-mono text-[11px]">
                            {JSON.stringify(parsedNew, null, 2)}
                          </pre>
                        </div>
                      ) : null}
                      {selectedLog.metadata ? (
                        <div>
                          <p className="mb-1 font-semibold text-foreground">Request Metadata</p>
                          <pre className="max-h-44 overflow-auto rounded-lg border border-border bg-muted/40 p-3 font-mono text-[11px]">
                            {JSON.stringify(selectedLog.metadata, null, 2)}
                          </pre>
                        </div>
                      ) : null}
                    </div>
                  </details>
                )}
              </div>
            );
          })() : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
