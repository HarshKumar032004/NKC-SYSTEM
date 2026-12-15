'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import {
  BarChart3,
  Clock,
  Loader2,
  Mail,
  MessageSquarePlus,
  Pencil,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
import { useBatches } from '@/lib/hooks/use-batches';
import { LeadFollowUpDialog } from './components/lead-follow-up-dialog';
import { LeadFormDialog } from './components/lead-form-dialog';
import { useAuthStore } from '@/store/auth-store';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { startRouteProgress } from '@/components/ui/route-progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { KpiCardSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/state-patterns';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

interface LeadFollowUp {
  id: string;
  notes: string;
  contactMethod: string;
  outcome?: string | null;
  nextFollowUpDate?: string | null;
  createdAt?: string;
}

interface LeadRecord {
  id: string;
  name: string;
  fatherName?: string | null;
  phone: string;
  email?: string | null;
  address?: string | null;
  comments?: string | null;
  source?: string | null;
  status: string;
  batchId?: string | null;
  sessionId?: string | null;
  batch?: { id: string; name: string } | null;
  session?: { id: string; name: string; isCurrent?: boolean } | null;
  createdAt: string;
  updatedAt?: string;
  assignedCounselor?: { id: string; email?: string | null } | null;
  followUps?: LeadFollowUp[];
}

const LEAD_STATUS_LABEL_MAP = new Map<string, string>([
  ['NEW', 'New'],
  ['CONTACTED', 'Contacted'],
  ['DEMO_SCHEDULED', 'Demo Scheduled'],
  ['COUNSELED', 'Counseled'],
  ['ADMISSION_PENDING', 'Admission Pending'],
  ['CONVERTED', 'Converted'],
  ['LOST', 'Lost'],
]);

const LEAD_ALLOWED_TRANSITIONS: Record<string, string[]> = {
  NEW: ['NEW', 'CONTACTED', 'LOST'],
  CONTACTED: ['CONTACTED', 'DEMO_SCHEDULED', 'COUNSELED', 'LOST'],
  DEMO_SCHEDULED: ['DEMO_SCHEDULED', 'COUNSELED', 'CONTACTED', 'LOST'],
  COUNSELED: ['COUNSELED', 'ADMISSION_PENDING', 'CONTACTED', 'LOST'],
  ADMISSION_PENDING: ['ADMISSION_PENDING', 'COUNSELED', 'LOST'],
  LOST: ['LOST', 'NEW'],
  CONVERTED: ['CONVERTED'],
};

const FILTER_STAGE_PILLS = [
  { id: 'ALL', label: 'All Leads' },
  { id: 'NEW', label: 'New' },
  { id: 'CONTACTED', label: 'Contacted' },
  { id: 'FOLLOW_UP', label: 'Follow-Up' },
  { id: 'CONVERTED', label: 'Converted' },
  { id: 'LOST', label: 'Lost' },
] as const;

const COMMON_SOURCES = ['Walk-in', 'Referral', 'Website', 'Phone Call', 'Social Media', 'Event'] as const;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'L';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

function getLatestFollowUp(lead: LeadRecord): LeadFollowUp | undefined {
  if (!lead.followUps?.length) return undefined;
  return [...lead.followUps].sort((a, b) => {
    const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tB - tA;
  })[0];
}

function isFollowUpStage(status: string): boolean {
  return (
    status === 'DEMO_SCHEDULED' ||
    status === 'COUNSELED' ||
    status === 'ADMISSION_PENDING'
  );
}

export default function AdmissionsPage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { user, activeBranchId } = useAuthStore();
  const effectiveBranchId = activeBranchId || user?.branchId || '';

  const { activeSessions, sessions: allSessions, currentSession } = useAcademicSessions();
  const { batches } = useBatches();

  const [followUpLead, setFollowUpLead] = useState<LeadRecord | null>(null);
  const [isNewLeadOpen, setIsNewLeadOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<LeadRecord | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [sessionFilter, setSessionFilter] = useState<string>('ALL');
  const [batchFilter, setBatchFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [pendingLeadIds, setPendingLeadIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const filterBatches = useMemo(() => {
    if (sessionFilter === 'ALL') return batches;
    return batches.filter((b) => !b.sessionId || b.sessionId === sessionFilter);
  }, [batches, sessionFilter]);

  const queryParams = useMemo(() => {
    const next: Record<string, string> = {};
    if (debouncedSearch.trim()) next.search = debouncedSearch.trim();
    if (statusFilter !== 'ALL' && statusFilter !== 'FOLLOW_UP') next.status = statusFilter;
    if (sessionFilter !== 'ALL') next.sessionId = sessionFilter;
    if (batchFilter !== 'ALL') next.batchId = batchFilter;
    return next;
  }, [debouncedSearch, statusFilter, sessionFilter, batchFilter]);

  const {
    data: leads = [],
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery<LeadRecord[]>({
    queryKey: ['leads', effectiveBranchId, queryParams],
    queryFn: async ({ signal }) => {
      const res = await apiClient.get<LeadRecord[]>('/admissions/leads', {
        params: queryParams,
        signal,
      });
      return res.data;
    },
    enabled: Boolean(effectiveBranchId),
    placeholderData: keepPreviousData,
  });

  const hasServerFilters = Object.keys(queryParams).length > 0;

  // Unfiltered branch summary for accurate funnel KPI cards (reuses `leads` when unfiltered to prevent duplicate GETs)
  const { data: unfilteredBranchLeads } = useQuery<LeadRecord[]>({
    queryKey: ['leads', effectiveBranchId, {}],
    queryFn: async ({ signal }) => {
      const res = await apiClient.get<LeadRecord[]>('/admissions/leads', { signal });
      return res.data;
    },
    enabled: Boolean(effectiveBranchId) && hasServerFilters,
  });

  const allBranchLeads = hasServerFilters ? (unfilteredBranchLeads ?? leads) : leads;

  const sourceOptions = useMemo(() => {
    const unique = new Set<string>(COMMON_SOURCES);
    const base = allBranchLeads.length > 0 ? allBranchLeads : leads;
    base.forEach((lead) => {
      if (lead.source?.trim()) unique.add(lead.source.trim());
    });
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [allBranchLeads, leads]);

  const visibleLeads = useMemo(() => {
    return leads.filter((lead) => {
      if (statusFilter === 'FOLLOW_UP' && !isFollowUpStage(lead.status)) return false;
      if (sourceFilter !== 'ALL' && (lead.source?.trim() || 'Direct') !== sourceFilter) {
        return false;
      }
      return true;
    });
  }, [leads, statusFilter, sourceFilter]);

  const kpiStats = useMemo(() => {
    const base = allBranchLeads.length > 0 ? allBranchLeads : leads;
    const total = base.length;
    const newCount = base.filter((l) => l.status === 'NEW').length;
    const contactedCount = base.filter((l) => l.status === 'CONTACTED').length;
    const followUpCount = base.filter((l) => isFollowUpStage(l.status)).length;
    const converted = base.filter((l) => l.status === 'CONVERTED').length;
    const conversionRate = total > 0 ? ((converted / total) * 100).toFixed(1) : '0.0';
    return { total, newCount, contactedCount, followUpCount, converted, conversionRate };
  }, [allBranchLeads, leads]);

  const invalidateLeadsAndDashboard = () => {
    queryClient.invalidateQueries({ queryKey: ['leads'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] });
    queryClient.invalidateQueries({ queryKey: ['reports', 'kpis'] });
  };

  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      await apiClient.patch(`/admissions/leads/${id}/status`, { status });
    },
    onMutate: async ({ id, status }) => {
      setPendingLeadIds((prev) => ({ ...prev, [id]: true }));
      await queryClient.cancelQueries({ queryKey: ['leads'] });

      const previousQueries = queryClient.getQueriesData<LeadRecord[]>({
        queryKey: ['leads'],
      });
      const targetLead = previousQueries
        .flatMap(([, entries]) => entries ?? [])
        .find((l) => l.id === id);

      const optimisticUpdatedAt = new Date().toISOString();
      queryClient.setQueriesData<LeadRecord[]>({ queryKey: ['leads'] }, (old) =>
        old?.map((lead) =>
          lead.id === id ? { ...lead, status, updatedAt: optimisticUpdatedAt } : lead,
        ),
      );

      return { previousQueries, leadName: targetLead?.name ?? 'Lead' };
    },
    onError: (err: unknown, _vars, context) => {
      if (context?.previousQueries) {
        for (const [key, data] of context.previousQueries) {
          queryClient.setQueryData(key, data);
        }
      }
      toast.error(
        `Could not update status: ${getApiErrorMessage(err, 'Invalid status transition.')}`,
      );
    },
    onSuccess: (_data, variables, context) => {
      const label = LEAD_STATUS_LABEL_MAP.get(variables.status) ?? variables.status;
      toast.success(`Updated ${context?.leadName ?? 'Lead'} status to ${label}`);
    },
    onSettled: (_data, _err, variables) => {
      setPendingLeadIds((prev) => {
        const next = { ...prev };
        delete next[variables.id];
        return next;
      });
      invalidateLeadsAndDashboard();
    },
  });

  const handleOpenCreateModal = () => {
    setEditingLead(null);
    setIsNewLeadOpen(true);
  };

  const handleOpenEditModal = (lead: LeadRecord) => {
    setIsNewLeadOpen(false);
    setEditingLead(lead);
  };

  const handleOpenEnrollment = (lead: LeadRecord) => {
    const params = new URLSearchParams({
      leadId: lead.id,
      name: lead.name,
      phone: lead.phone,
      email: lead.email || '',
    });
    if (lead.fatherName?.trim()) params.set('fatherName', lead.fatherName.trim());
    if (lead.address?.trim()) params.set('address', lead.address.trim());
    const resolvedBatchId = lead.batchId || lead.batch?.id;
    const resolvedSessionId = lead.sessionId || lead.session?.id;
    if (resolvedBatchId) params.set('batchId', resolvedBatchId);
    if (resolvedSessionId) params.set('sessionId', resolvedSessionId);
    startRouteProgress();
    router.push(`/students/new?${params.toString()}`);
  };

  const hasActiveFilters =
    Boolean(searchInput.trim()) ||
    statusFilter !== 'ALL' ||
    sessionFilter !== 'ALL' ||
    batchFilter !== 'ALL' ||
    sourceFilter !== 'ALL';

  const clearFilters = () => {
    setSearchInput('');
    setStatusFilter('ALL');
    setSessionFilter('ALL');
    setBatchFilter('ALL');
    setSourceFilter('ALL');
  };

  if (!effectiveBranchId && user?.role === 'SUPER_ADMIN') {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Admissions Lead Manager"
          description="Select a campus in the top bar to manage admissions inquiries."
        />
        <EmptyState
          icon={UserPlus}
          title="No active branch selected"
          description="Choose a branch from the header selector to view and manage its leads."
        />
      </div>
    );
  }

  return (
    <div className="page-enter flex flex-col gap-6">
      {/* Header */}
      <PageHeader
        title="Admissions Lead Manager"
        description="Track prospective inquiries across academic sessions and batches from first call to enrollment."
      >
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/60 px-2.5 py-1 text-xs text-muted-foreground"
            title="All admissions inquiries are preserved permanently in institute records."
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Leads are permanently retained
          </span>
          {isFetching && !isLoading && (
            <Loader2
              className="h-4 w-4 animate-spin text-muted-foreground"
              aria-label="Refreshing admissions leads"
            />
          )}
          <Button variant="outline" size="sm" asChild>
            <Link href="/admissions/performance">
              <BarChart3 className="h-4 w-4 text-primary" aria-hidden="true" />
              Performance
            </Link>
          </Button>
          <Button size="sm" onClick={handleOpenCreateModal}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Lead
          </Button>
        </div>
      </PageHeader>

      {/* Funnel KPI Strip */}
      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <KpiCardSkeleton key={i} />
          ))}
        </div>
      ) : (
        <section
          aria-label="Admissions funnel metrics"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5"
        >
          {[
            {
              label: 'Total Leads',
              value: kpiStats.total.toLocaleString('en-IN'),
              hint: 'All active & archived inquiries',
              icon: Users,
              accent: 'border-primary/20 bg-primary-subtle text-primary',
            },
            {
              label: 'New',
              value: kpiStats.newCount.toLocaleString('en-IN'),
              hint: 'Awaiting first outreach',
              icon: UserPlus,
              accent: 'border-info/20 bg-info-subtle text-info',
            },
            {
              label: 'Contacted',
              value: kpiStats.contactedCount.toLocaleString('en-IN'),
              hint: 'Initial conversation started',
              icon: Phone,
              accent: 'border-primary/20 bg-primary-subtle text-primary',
            },
            {
              label: 'Follow-Up',
              value: kpiStats.followUpCount.toLocaleString('en-IN'),
              hint: 'Demo, counseled, or pending',
              icon: Clock,
              accent: 'border-amber-500/25 bg-highlight-subtle text-highlight',
            },
            {
              label: 'Converted',
              value: kpiStats.converted.toLocaleString('en-IN'),
              hint: `${kpiStats.conversionRate}% conversion rate`,
              icon: TrendingUp,
              accent: 'border-success/20 bg-success-subtle text-success',
            },
          ].map(({ label, value, hint, icon: Icon, accent }) => (
            <Card key={label} className="min-w-0 overflow-hidden">
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-muted-foreground">{label}</p>
                    <p className="numeric mt-1.5 text-2xl font-semibold tracking-tight text-foreground">
                      {value}
                    </p>
                  </div>
                  <div
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                      accent,
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                </div>
                <p className="numeric mt-2 truncate text-[11px] text-muted-foreground">{hint}</p>
              </CardContent>
            </Card>
          ))}
        </section>
      )}

      {/* Stage Tabs + Filter Toolbar */}
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter leads by stage">
            {FILTER_STAGE_PILLS.map((pill) => {
              const active = statusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(pill.id)}
                  className={cn(
                    'rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                    active
                      ? 'border-primary/30 bg-primary text-primary-foreground shadow-xs'
                      : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search by name, father's name, phone, address, or comments…"
                aria-label="Search leads"
                className="pl-9 pr-8"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label="Clear lead search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:flex lg:items-center">
              <Select value={sessionFilter} onValueChange={setSessionFilter}>
                <SelectTrigger className="w-full lg:w-[175px]" aria-label="Filter by academic session">
                  <SelectValue placeholder="All Sessions" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Sessions</SelectItem>
                  {allSessions.map((session) => (
                    <SelectItem key={session.id} value={session.id}>
                      {session.name} {session.isCurrent ? '(Current)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={batchFilter} onValueChange={setBatchFilter}>
                <SelectTrigger className="w-full lg:w-[175px]" aria-label="Filter by batch">
                  <SelectValue placeholder="All Batches" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Batches</SelectItem>
                  {filterBatches.map((batch) => (
                    <SelectItem key={batch.id} value={batch.id}>
                      {batch.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={sourceFilter} onValueChange={setSourceFilter}>
                <SelectTrigger className="w-full lg:w-[155px]" aria-label="Filter by source">
                  <SelectValue placeholder="All Sources" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Sources</SelectItem>
                  {sourceOptions.map((src) => (
                    <SelectItem key={src} value={src}>
                      {src}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {hasActiveFilters && (
                <Button variant="ghost" size="sm" onClick={clearFilters} className="shrink-0">
                  Reset
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Main Content */}
      {isError ? (
        <ErrorState
          title="Failed to load admissions leads"
          description={getApiErrorMessage(error, 'Unable to retrieve branch leads right now.')}
          onRetry={refetch}
        />
      ) : isLoading ? (
        <TableSkeleton rows={6} columns={6} />
      ) : visibleLeads.length === 0 ? (
        <EmptyState
          icon={UserCheck}
          title={hasActiveFilters ? 'No matching leads found' : 'No inquiries recorded yet'}
          description={
            hasActiveFilters
              ? 'Try clearing your active stage, batch, session, or search filters.'
              : 'Add your first prospective student inquiry to start tracking counseling progress.'
          }
          actionLabel={hasActiveFilters ? 'Reset Filters' : 'New Lead'}
          onAction={hasActiveFilters ? clearFilters : handleOpenCreateModal}
        />
      ) : (
        <>
          {/* Mobile Lead Cards */}
          <div className="grid gap-3 md:hidden">
            {visibleLeads.map((lead) => {
              const lastTouch = getLatestFollowUp(lead);
              const allowedOptions = LEAD_ALLOWED_TRANSITIONS[lead.status] ?? [lead.status];
              const isConverted = lead.status === 'CONVERTED';
              const canConvert = lead.status !== 'CONVERTED' && lead.status !== 'LOST';

              return (
                <Card key={lead.id} className="border-border bg-card shadow-xs">
                  <CardContent className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar className="h-9 w-9 shrink-0 rounded-lg border border-border">
                          <AvatarFallback className="rounded-lg bg-primary-subtle text-xs font-semibold text-primary">
                            {getInitials(lead.name)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-foreground">{lead.name}</p>
                          {lead.fatherName && (
                            <p className="truncate text-[11px] text-muted-foreground">
                              S/D/o {lead.fatherName}
                            </p>
                          )}
                          <p className="numeric text-xs text-muted-foreground">{lead.phone}</p>
                          {lead.email && (
                            <p className="truncate text-[11px] text-muted-foreground">{lead.email}</p>
                          )}
                          {lead.address && (
                            <p className="line-clamp-1 text-[11px] text-muted-foreground">
                              {lead.address}
                            </p>
                          )}
                        </div>
                      </div>

                      {pendingLeadIds[lead.id] ? (
                        <Badge variant="primary" className="shrink-0 gap-1">
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          Syncing
                        </Badge>
                      ) : (
                        <StatusBadge status={lead.status} />
                      )}
                    </div>

                    {lead.comments && (
                      <p className="line-clamp-2 rounded-md border border-border/60 bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                        {lead.comments}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5">
                      {lead.batch?.name && <Badge variant="info">{lead.batch.name}</Badge>}
                      {lead.session?.name && (
                        <Badge variant="outline" className="numeric">
                          {lead.session.name}
                        </Badge>
                      )}
                      {lead.source && <Badge variant="secondary">{lead.source}</Badge>}
                    </div>

                    {lastTouch && (
                      <div className="rounded-lg border border-border/70 bg-muted/40 p-2.5 text-xs text-muted-foreground">
                        <p className="line-clamp-2 text-foreground">{lastTouch.notes}</p>
                        {lastTouch.createdAt && (
                          <span className="numeric mt-1 block text-[10px]">
                            {format(new Date(lastTouch.createdAt), 'dd MMM, HH:mm')}
                          </span>
                        )}
                      </div>
                    )}

                    {!isConverted && (
                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground">Stage</Label>
                        <Select
                          value={lead.status}
                          disabled={pendingLeadIds[lead.id]}
                          onValueChange={(nextStatus) => {
                            if (nextStatus !== lead.status) {
                              updateStatusMutation.mutate({ id: lead.id, status: nextStatus });
                            }
                          }}
                        >
                          <SelectTrigger aria-label={`Change stage for ${lead.name}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {allowedOptions.map((st) => (
                              <SelectItem key={st} value={st}>
                                {LEAD_STATUS_LABEL_MAP.get(st) ?? st}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-2.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleOpenEditModal(lead)}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setFollowUpLead(lead)}
                      >
                        <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                        Follow-Up ({lead.followUps?.length ?? 0})
                      </Button>
                      {canConvert && (
                        <Button
                          size="sm"
                          variant="success"
                          onClick={() => handleOpenEnrollment(lead)}
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          Convert
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Desktop Leads Table */}
          <Card className="hidden overflow-hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead>Lead &amp; Notes</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>Session &amp; Batch</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead>Follow-Ups</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleLeads.map((lead) => {
                  const lastTouch = getLatestFollowUp(lead);
                  const allowedOptions = LEAD_ALLOWED_TRANSITIONS[lead.status] ?? [lead.status];
                  const isConverted = lead.status === 'CONVERTED';
                  const canConvert = lead.status !== 'CONVERTED' && lead.status !== 'LOST';

                  return (
                    <TableRow key={lead.id}>
                      <TableCell className="max-w-[260px]">
                        <div className="flex items-start gap-2.5">
                          <Avatar className="mt-0.5 h-8 w-8 shrink-0 rounded-lg border border-border">
                            <AvatarFallback className="rounded-lg bg-primary-subtle text-xs font-semibold text-primary">
                              {getInitials(lead.name)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-foreground">{lead.name}</p>
                            {lead.fatherName && (
                              <p className="truncate text-[11px] text-muted-foreground">
                                Father: <span className="font-medium text-foreground">{lead.fatherName}</span>
                              </p>
                            )}
                            {lead.comments ? (
                              <p className="line-clamp-1 text-xs text-muted-foreground">
                                {lead.comments}
                              </p>
                            ) : lastTouch ? (
                              <p className="line-clamp-1 text-xs text-muted-foreground">
                                {lastTouch.notes}
                              </p>
                            ) : (
                              <p className="text-xs text-muted-foreground">No comments logged</p>
                            )}
                          </div>
                        </div>
                      </TableCell>

                      <TableCell>
                        <div className="space-y-0.5">
                          <p className="numeric text-xs font-medium text-foreground">{lead.phone}</p>
                          {lead.email && (
                            <p className="flex max-w-[180px] items-center gap-1 truncate text-[11px] text-muted-foreground">
                              <Mail className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{lead.email}</span>
                            </p>
                          )}
                          {lead.address && (
                            <p className="line-clamp-1 max-w-[200px] text-[11px] text-muted-foreground">
                              {lead.address}
                            </p>
                          )}
                        </div>
                      </TableCell>

                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {lead.session?.name && (
                            <Badge variant="outline" className="numeric">
                              {lead.session.name}
                            </Badge>
                          )}
                          {lead.batch?.name ? (
                            <Badge variant="info">{lead.batch.name}</Badge>
                          ) : (
                            <Badge variant="outline">Unassigned</Badge>
                          )}
                        </div>
                      </TableCell>

                      <TableCell>
                        <Badge variant="secondary">{lead.source || 'Direct'}</Badge>
                      </TableCell>

                      <TableCell>
                        {isConverted ? (
                          <StatusBadge status="CONVERTED" />
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <Select
                              value={lead.status}
                              disabled={pendingLeadIds[lead.id]}
                              onValueChange={(nextStatus) => {
                                if (nextStatus !== lead.status) {
                                  updateStatusMutation.mutate({ id: lead.id, status: nextStatus });
                                }
                              }}
                            >
                              <SelectTrigger
                                className="h-8 w-[164px] text-xs"
                                aria-label={`Status for ${lead.name}`}
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {allowedOptions.map((st) => (
                                  <SelectItem key={st} value={st}>
                                    {LEAD_STATUS_LABEL_MAP.get(st) ?? st}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {pendingLeadIds[lead.id] && (
                              <Badge variant="primary" className="gap-1 text-[10px]">
                                <Loader2 className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
                                Syncing
                              </Badge>
                            )}
                          </div>
                        )}
                      </TableCell>

                      <TableCell>
                        <div className="space-y-0.5">
                          <span className="numeric text-xs font-medium text-foreground">
                            {lead.followUps?.length ?? 0} note{(lead.followUps?.length ?? 0) === 1 ? '' : 's'}
                          </span>
                          <p className="numeric text-[11px] text-muted-foreground">
                            {format(
                              new Date(lastTouch?.createdAt || lead.updatedAt || lead.createdAt),
                              'dd MMM, HH:mm',
                            )}
                          </p>
                        </div>
                      </TableCell>

                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Edit ${lead.name}`}
                            onClick={() => handleOpenEditModal(lead)}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setFollowUpLead(lead)}
                          >
                            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                            Follow-Up
                          </Button>
                          {canConvert ? (
                            <Button
                              size="sm"
                              variant="success"
                              onClick={() => handleOpenEnrollment(lead)}
                            >
                              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                              Convert
                            </Button>
                          ) : (
                            <Button size="sm" variant="outline" disabled>
                              {isConverted ? 'Converted' : 'Closed'}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        </>
      )}

      <LeadFormDialog
        isOpen={isNewLeadOpen || Boolean(editingLead)}
        onClose={() => {
          setIsNewLeadOpen(false);
          setEditingLead(null);
        }}
        leadToEdit={editingLead}
        activeSessions={activeSessions}
        allSessions={allSessions}
        currentSessionId={currentSession?.id}
        batches={batches}
        sourceOptions={sourceOptions}
      />

      <LeadFollowUpDialog
        lead={followUpLead}
        onClose={() => setFollowUpLead(null)}
        onConvertToStudent={() => {
          if (followUpLead) {
            handleOpenEnrollment(followUpLead);
          }
        }}
      />
    </div>
  );
}
