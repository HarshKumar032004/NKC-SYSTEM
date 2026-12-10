'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Filter,
  History,
  UserCheck,
} from 'lucide-react';

import { apiClient } from '@/lib/api/client';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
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

export interface StudentAuditLogItem {
  id: string;
  action: string;
  entity?: string;
  entityId?: string;
  module?: string | null;
  summary?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  oldData?: unknown;
  newData?: unknown;
  metadata?: unknown;
  createdAt: string;
  user?: {
    id?: string;
    name?: string | null;
    email?: string | null;
    role?: { name: string } | null;
  } | null;
  branch?: { id: string; name: string; code?: string | null } | null;
}

interface StudentAuditLogsResponse {
  data: StudentAuditLogItem[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

interface FieldChangeRow {
  field: string;
  label: string;
  before: unknown;
  after: unknown;
}

function parseJsonSafe(val: unknown): Record<string, unknown> | null {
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

function formatAuditValue(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

function extractFieldChanges(entry: StudentAuditLogItem): FieldChangeRow[] {
  const metaObj = parseJsonSafe(entry.metadata);
  const newObj = parseJsonSafe(entry.newData);
  const oldObj = parseJsonSafe(entry.oldData);

  const explicitChanges = (metaObj?.changes ?? newObj?.changes) as unknown;
  if (Array.isArray(explicitChanges) && explicitChanges.length > 0) {
    return explicitChanges.filter(
      (item): item is FieldChangeRow =>
        Boolean(item && typeof item === 'object' && 'label' in item),
    );
  }

  if (oldObj && newObj) {
    const oldMap = new Map<string, unknown>(Object.entries(oldObj));
    const newMap = new Map<string, unknown>(Object.entries(newObj));
    const keys = Array.from(new Set([...oldMap.keys(), ...newMap.keys()])).filter(
      (k) => k !== 'changes',
    );
    const derived: FieldChangeRow[] = [];
    for (const key of keys) {
      const prevVal = oldMap.get(key);
      const nextVal = newMap.get(key);
      if (JSON.stringify(prevVal) !== JSON.stringify(nextVal)) {
        derived.push({
          field: key,
          label: key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()),
          before: prevVal,
          after: nextVal,
        });
      }
    }
    return derived;
  }

  return [];
}

function extractFinancialMeta(entry: StudentAuditLogItem) {
  const metaObj = parseJsonSafe(entry.metadata);
  const newObj = parseJsonSafe(entry.newData);
  const merged = { ...(newObj ?? {}), ...(metaObj ?? {}) };

  const collectedAmount =
    typeof merged.collectedAmount === 'number' ? merged.collectedAmount : null;
  const requiredAmount =
    typeof merged.requiredAmount === 'number'
      ? merged.requiredAmount
      : typeof merged.totalRequiredAmount === 'number'
        ? merged.totalRequiredAmount
        : null;
  const remainingDue = typeof merged.remainingDue === 'number' ? merged.remainingDue : null;
  const fineAmount = typeof merged.fineAmount === 'number' ? merged.fineAmount : null;
  const paymentMethod =
    typeof merged.paymentMethod === 'string' ? merged.paymentMethod : null;

  return {
    collectedAmount,
    requiredAmount,
    remainingDue,
    fineAmount,
    paymentMethod,
  };
}

function getActionBadgeVariant(action: string) {
  switch (action) {
    case 'CREATE':
    case 'PAYMENT':
      return 'success' as const;
    case 'NO_DUES_CERTIFICATE_GENERATED':
      return 'info' as const;
    case 'UPDATE':
    case 'ISSUE':
      return 'warning' as const;
    case 'DELETE':
    case 'SECURITY':
      return 'destructive' as const;
    default:
      return 'secondary' as const;
  }
}

export function StudentAuditTab({
  studentId,
  initialAuditHistory = [],
}: {
  studentId: string;
  initialAuditHistory?: StudentAuditLogItem[];
}) {
  const [actionFilter, setActionFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [selectedEntry, setSelectedEntry] = useState<StudentAuditLogItem | null>(null);

  const { data, isLoading } = useQuery<StudentAuditLogsResponse>({
    queryKey: ['student-audit-logs', studentId, actionFilter, page],
    queryFn: async () => {
      const res = await apiClient.get<StudentAuditLogsResponse>(
        `/students/${studentId}/audit-logs`,
        {
          params: {
            action: actionFilter !== 'ALL' ? actionFilter : undefined,
            page,
            limit: 25,
          },
        },
      );
      return res.data;
    },
    enabled: Boolean(studentId),
  });

  const logs = data?.data ?? (page === 1 && actionFilter === 'ALL' ? initialAuditHistory : []);
  const total = data?.meta?.total ?? logs.length;
  const totalPages = data?.meta?.totalPages ?? 1;

  const selectedChanges = selectedEntry ? extractFieldChanges(selectedEntry) : [];
  const selectedFinancial = selectedEntry ? extractFinancialMeta(selectedEntry) : null;
  const selectedOld = selectedEntry ? parseJsonSafe(selectedEntry.oldData) : null;
  const selectedNew = selectedEntry ? parseJsonSafe(selectedEntry.newData) : null;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <History className="h-4 w-4 text-primary" aria-hidden="true" />
            Permanent Student Activity &amp; Audit Trail
          </CardTitle>
          <CardDescription>
            Immutable record of all profile edits, fee payments, fines, hostel shifts, inventory
            issues, and certificates.
          </CardDescription>
        </div>

        <div className="flex items-center gap-2">
          <Select
            value={actionFilter}
            onValueChange={(v) => {
              setActionFilter(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-[210px]" aria-label="Filter student audit actions">
              <Filter className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Actions ({total})</SelectItem>
              <SelectItem value="PAYMENT">Fee Payments</SelectItem>
              <SelectItem value="UPDATE">Updates &amp; Hostel Shifts</SelectItem>
              <SelectItem value="CREATE">Creations &amp; Fines</SelectItem>
              <SelectItem value="ISSUE">Inventory Issuance</SelectItem>
              <SelectItem value="NO_DUES_CERTIFICATE_GENERATED">No-Dues Certificates</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {isLoading && logs.length === 0 ? (
          <TableSkeleton rows={5} columns={4} />
        ) : logs.length === 0 ? (
          <EmptyState
            type="generic"
            title="No audit events match your filter"
            description="Administrative changes, fee payments, hostel updates, and certificate downloads will appear here."
            className="py-8"
          />
        ) : (
          <div className="divide-y divide-border/80 rounded-xl border border-border">
            {logs.map((entry) => {
              const actorDisplay =
                entry.actorName || entry.user?.name || entry.user?.email || 'System';
              const actorRole = entry.actorRole || entry.user?.role?.name || null;
              const changes = extractFieldChanges(entry);
              const financial = extractFinancialMeta(entry);

              return (
                <div
                  key={entry.id}
                  className="flex flex-col gap-3 p-4 transition-colors hover:bg-muted/30 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={getActionBadgeVariant(entry.action)}>
                        {entry.action.replace(/_/g, ' ')}
                      </Badge>
                      {entry.entity && (
                        <Badge variant="outline" className="text-[11px]">
                          {entry.entity}
                        </Badge>
                      )}
                      <span className="numeric text-xs text-muted-foreground">
                        {format(new Date(entry.createdAt), 'dd MMM yyyy · hh:mm a')}
                      </span>
                    </div>

                    <p className="text-sm font-medium text-foreground">
                      {entry.summary || `${entry.action} on ${entry.entity || 'Student'}`}
                    </p>

                    {(financial.collectedAmount !== null ||
                      financial.requiredAmount !== null ||
                      financial.fineAmount !== null) && (
                      <div className="numeric flex flex-wrap items-center gap-2 text-xs">
                        {financial.collectedAmount !== null && (
                          <Badge variant="success">
                            Collected: {formatCurrencyFromPaise(financial.collectedAmount)}
                          </Badge>
                        )}
                        {financial.requiredAmount !== null && (
                          <Badge variant="outline">
                            Required: {formatCurrencyFromPaise(financial.requiredAmount)}
                          </Badge>
                        )}
                        {financial.remainingDue !== null && (
                          <Badge variant={financial.remainingDue > 0 ? 'warning' : 'success'}>
                            Remaining Due: {formatCurrencyFromPaise(financial.remainingDue)}
                          </Badge>
                        )}
                        {financial.fineAmount !== null && financial.fineAmount > 0 && (
                          <Badge variant="warning">
                            Fine: {formatCurrencyFromPaise(financial.fineAmount)}
                          </Badge>
                        )}
                        {financial.paymentMethod && (
                          <Badge variant="secondary">{financial.paymentMethod}</Badge>
                        )}
                      </div>
                    )}

                    {changes.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        {changes.slice(0, 3).map((ch) => (
                          <span key={ch.field} className="inline-flex items-center gap-1">
                            <strong className="text-foreground">{ch.label}:</strong>{' '}
                            <span className="line-through opacity-75">
                              {formatAuditValue(ch.before)}
                            </span>{' '}
                            →{' '}
                            <span className="font-medium text-emerald-700 dark:text-emerald-400">
                              {formatAuditValue(ch.after)}
                            </span>
                          </span>
                        ))}
                        {changes.length > 3 && (
                          <span className="text-[11px] font-medium text-primary">
                            +{changes.length - 3} more field(s)
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1 font-medium text-foreground">
                        <UserCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                        {actorDisplay}
                      </span>
                      {actorRole && (
                        <Badge variant="secondary" className="text-[10px]">
                          {actorRole}
                        </Badge>
                      )}
                      {entry.ipAddress && (
                        <span className="numeric text-[11px]">IP: {entry.ipAddress}</span>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setSelectedEntry(entry)}
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      View Diff
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
            <span className="numeric">
              Page {page} of {totalPages} · {total} events
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Prev
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        )}
      </CardContent>

      <Dialog open={Boolean(selectedEntry)} onOpenChange={(open) => !open && setSelectedEntry(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Audit Activity Details</DialogTitle>
            <DialogDescription>
              {selectedEntry?.summary || 'Detailed change log and metadata inspection'}
            </DialogDescription>
          </DialogHeader>

          {selectedEntry && (
            <div className="max-h-[68vh] space-y-4 overflow-y-auto pr-1">
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/35 p-3.5 text-sm sm:grid-cols-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Actor
                  </p>
                  <p className="mt-0.5 font-medium text-foreground">
                    {selectedEntry.actorName ||
                      selectedEntry.user?.name ||
                      selectedEntry.user?.email ||
                      'System'}
                    {selectedEntry.actorRole ? ` (${selectedEntry.actorRole})` : ''}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Timestamp
                  </p>
                  <p className="numeric mt-0.5 font-medium text-foreground">
                    {format(new Date(selectedEntry.createdAt), 'dd MMM yyyy, hh:mm:ss a')}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Action &amp; Entity
                  </p>
                  <p className="mt-0.5 text-foreground">
                    {selectedEntry.action} · {selectedEntry.entity || 'Record'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    IP Address
                  </p>
                  <p className="numeric mt-0.5 text-foreground">
                    {selectedEntry.ipAddress || 'Unavailable'}
                  </p>
                </div>
              </div>

              {selectedFinancial &&
                (selectedFinancial.collectedAmount !== null ||
                  selectedFinancial.requiredAmount !== null ||
                  selectedFinancial.fineAmount !== null) && (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {selectedFinancial.collectedAmount !== null && (
                      <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-3">
                        <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                          Collected
                        </p>
                        <p className="numeric mt-0.5 text-sm font-bold text-foreground">
                          {formatCurrencyFromPaise(selectedFinancial.collectedAmount)}
                        </p>
                      </div>
                    )}
                    {selectedFinancial.requiredAmount !== null && (
                      <div className="rounded-lg border border-border bg-muted/40 p-3">
                        <p className="text-[11px] font-semibold text-muted-foreground">
                          Required Fee
                        </p>
                        <p className="numeric mt-0.5 text-sm font-bold text-foreground">
                          {formatCurrencyFromPaise(selectedFinancial.requiredAmount)}
                        </p>
                      </div>
                    )}
                    {selectedFinancial.remainingDue !== null && (
                      <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3">
                        <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                          Remaining Due
                        </p>
                        <p className="numeric mt-0.5 text-sm font-bold text-foreground">
                          {formatCurrencyFromPaise(selectedFinancial.remainingDue)}
                        </p>
                      </div>
                    )}
                    {selectedFinancial.fineAmount !== null && (
                      <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3">
                        <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                          Fine Amount
                        </p>
                        <p className="numeric mt-0.5 text-sm font-bold text-foreground">
                          {formatCurrencyFromPaise(selectedFinancial.fineAmount)}
                        </p>
                      </div>
                    )}
                  </div>
                )}

              {selectedChanges.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Field Changes (Before → After)
                  </p>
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
                        {selectedChanges.map((change) => (
                          <TableRow key={change.field}>
                            <TableCell className="font-medium text-foreground">
                              {change.label}
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {formatAuditValue(change.before)}
                            </TableCell>
                            <TableCell className="font-medium text-emerald-700 dark:text-emerald-400">
                              {formatAuditValue(change.after)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}

              {(selectedOld || selectedNew) && (
                <details className="rounded-lg border border-border bg-muted/25 p-3">
                  <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">
                    Inspect Raw Snapshot Data
                  </summary>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <p className="mb-1 text-[11px] font-semibold text-muted-foreground">
                        Previous Data
                      </p>
                      <pre className="max-h-44 overflow-auto rounded-md bg-muted p-2 text-[11px] text-foreground">
                        {selectedOld ? JSON.stringify(selectedOld, null, 2) : 'None'}
                      </pre>
                    </div>
                    <div>
                      <p className="mb-1 text-[11px] font-semibold text-muted-foreground">
                        New Data
                      </p>
                      <pre className="max-h-44 overflow-auto rounded-md bg-muted p-2 text-[11px] text-foreground">
                        {selectedNew ? JSON.stringify(selectedNew, null, 2) : 'None'}
                      </pre>
                    </div>
                  </div>
                </details>
              )}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSelectedEntry(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
