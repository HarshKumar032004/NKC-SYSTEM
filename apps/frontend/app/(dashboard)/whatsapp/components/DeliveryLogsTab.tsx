'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  RotateCw,
  Search,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  ALL_WHATSAPP_CATEGORIES,
  WHATSAPP_DELIVERY_STATUSES,
  WHATSAPP_TEMPLATE_DEFAULTS,
  type WhatsappCategory,
  type WhatsappLogDto,
  type WhatsappLogsListResponseDto,
} from '@nkc/shared-types';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAuthStore } from '@/store/auth-store';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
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

const TEMPLATE_DEFAULTS_MAP = new Map<
  WhatsappCategory,
  (typeof WHATSAPP_TEMPLATE_DEFAULTS)[WhatsappCategory]
>(
  Object.entries(WHATSAPP_TEMPLATE_DEFAULTS) as Array<
    [WhatsappCategory, (typeof WHATSAPP_TEMPLATE_DEFAULTS)[WhatsappCategory]]
  >,
);

const ALLOWED_STATUS_FILTERS = new Set<string>(['ALL', ...WHATSAPP_DELIVERY_STATUSES]);

export function DeliveryLogsTab({ initialStatus }: { initialStatus?: string }) {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const queryClient = useQueryClient();

  const normalizedInitialStatus = initialStatus?.trim().toUpperCase() ?? 'ALL';
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>(() =>
    ALLOWED_STATUS_FILTERS.has(normalizedInitialStatus) ? normalizedInitialStatus : 'ALL',
  );

  useEffect(() => {
    const next = initialStatus?.trim().toUpperCase();
    if (next && ALLOWED_STATUS_FILTERS.has(next)) {
      setStatusFilter(next);
      setPage(1);
    }
  }, [initialStatus]);
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [retryingLogId, setRetryingLogId] = useState<string | null>(null);

  const {
    data,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery<WhatsappLogsListResponseDto>({
    queryKey: [
      'whatsapp-logs',
      activeBranchId,
      categoryFilter,
      statusFilter,
      startDate,
      endDate,
      search.trim(),
      page,
    ],
    queryFn: async () => {
      const res = await apiClient.get<WhatsappLogsListResponseDto>('/whatsapp/logs', {
        params: {
          branchId: activeBranchId,
          page,
          limit: 20,
          ...(categoryFilter !== 'ALL' ? { category: categoryFilter } : {}),
          ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
          ...(startDate ? { startDate } : {}),
          ...(endDate ? { endDate } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
        },
      });
      return res.data;
    },
    enabled: Boolean(activeBranchId),
  });

  const retryMutation = useMutation<WhatsappLogDto, unknown, string>({
    mutationFn: async (logId: string) => {
      setRetryingLogId(logId);
      const res = await apiClient.post<WhatsappLogDto>(`/whatsapp/logs/${logId}/retry`);
      return res.data;
    },
    onSuccess: () => {
      toast.success('Message re-queued for WhatsApp delivery.');
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-logs'] });
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, 'Failed to retry WhatsApp message.'));
    },
    onSettled: () => {
      setRetryingLogId(null);
    },
  });

  const summary = data?.summary ?? {
    queued: 0,
    sent: 0,
    delivered: 0,
    read: 0,
    failed: 0,
  };

  return (
    <div className="space-y-4">
      {/* Status Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-xl border border-border bg-card p-3">
          <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Queued
          </div>
          <div className="numeric mt-1 text-xl font-bold text-amber-600 dark:text-amber-400">
            {summary.queued}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Sent
          </div>
          <div className="numeric mt-1 text-xl font-bold text-teal-600 dark:text-teal-400">
            {summary.sent}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Delivered
          </div>
          <div className="numeric mt-1 text-xl font-bold text-emerald-600 dark:text-emerald-400">
            {summary.delivered}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Read
          </div>
          <div className="numeric mt-1 text-xl font-bold text-primary">{summary.read}</div>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Failed
          </div>
          <div className="numeric mt-1 text-xl font-bold text-rose-600 dark:text-rose-400">
            {summary.failed}
          </div>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <CardTitle className="text-base">Delivery Audit Log</CardTitle>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </Button>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="relative lg:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search student, phone, or message..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="pl-9"
              />
            </div>

            <Select
              value={categoryFilter}
              onValueChange={(v) => {
                setCategoryFilter(v);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Filter logs by category">
                <SelectValue placeholder="All Categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Categories</SelectItem>
                {ALL_WHATSAPP_CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {TEMPLATE_DEFAULTS_MAP.get(c)?.label ?? c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={statusFilter}
              onValueChange={(v) => {
                setStatusFilter(v);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Filter logs by status">
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Statuses</SelectItem>
                {WHATSAPP_DELIVERY_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                aria-label="Start date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setPage(1);
                }}
                className="text-xs"
              />
              <Input
                type="date"
                aria-label="End date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setPage(1);
                }}
                className="text-xs"
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-border">
            {isLoading ? (
              <TableSkeleton rows={6} columns={6} />
            ) : isError ? (
              <EmptyState type="error" retry={refetch} />
            ) : !data || data.items.length === 0 ? (
              <EmptyState
                type="search"
                title="No WhatsApp logs found"
                description="Send an alert from Send Alerts or /fees, or clear active log filters."
              />
            ) : (
              <Table aria-label="WhatsApp delivery logs">
                <TableHeader>
                  <TableRow>
                    <TableHead>Time (IST)</TableHead>
                    <TableHead>Student &amp; Recipient</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Message Preview</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((log) => {
                    const catLabel =
                      TEMPLATE_DEFAULTS_MAP.get(log.category as WhatsappCategory)?.label ??
                      log.category;
                    const created = new Date(log.createdAt);
                    const isRetryable = log.status === 'FAILED';
                    const retryingThis = retryingLogId === log.id;

                    return (
                      <TableRow key={log.id}>
                        <TableCell className="numeric whitespace-nowrap text-xs text-muted-foreground">
                          <div>
                            {created.toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </div>
                          <div>
                            {created.toLocaleTimeString('en-IN', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="font-medium text-foreground">
                            {log.studentName || log.recipientName || 'Parent'}
                          </div>
                          <div className="numeric text-xs text-muted-foreground">
                            +{log.recipientPhone}
                            {log.recipientName && log.studentName
                              ? ` • ${log.recipientName}`
                              : ''}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col items-start gap-1">
                            <Badge variant="outline">{catLabel}</Badge>
                            <span className="numeric text-[10px] text-muted-foreground">
                              {log.providerMode}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="max-w-sm">
                          <p
                            className="line-clamp-2 text-xs leading-relaxed text-foreground"
                            title={log.renderedMessage}
                          >
                            {log.renderedMessage}
                          </p>
                          {log.metaMessageId && (
                            <span className="numeric text-[10px] text-muted-foreground">
                              ID: {log.metaMessageId}
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="space-y-1">
                            <StatusBadge status={log.status} />
                            {log.errorMessage && (
                              <p
                                className="max-w-xs text-[11px] text-rose-600 dark:text-rose-400"
                                title={log.errorMessage}
                              >
                                {log.errorMessage}
                              </p>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          {isRetryable ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={retryingThis}
                              onClick={() => retryMutation.mutate(log.id)}
                            >
                              {retryingThis ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              Retry
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              {log.sentByName || 'System'}
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </div>

          {data && data.totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <div className="numeric">
                Page {data.page} of {data.totalPages} ({data.total} total)
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page >= data.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
