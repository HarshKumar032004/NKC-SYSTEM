'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { DragDropContext, Droppable, Draggable, type DropResult } from '@hello-pangea/dnd';
import { format } from 'date-fns';
import {
  BarChart3,
  Clock,
  Kanban,
  List,
  Loader2,
  Mail,
  MessageSquarePlus,
  MoreVertical,
  Phone,
  Plus,
  Search,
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
import { useAuthStore } from '@/store/auth-store';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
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
import { ErrorState } from '@/components/ui/state-patterns';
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
  phone: string;
  email?: string | null;
  source?: string | null;
  status: string;
  createdAt: string;
  updatedAt?: string;
  assignedCounselor?: { id: string; email?: string | null } | null;
  followUps?: LeadFollowUp[];
}

const STATUS_COLUMNS = [
  { id: 'NEW', title: 'New Leads', dotClass: 'bg-teal-500' },
  { id: 'CONTACTED', title: 'Contacted', dotClass: 'bg-primary' },
  { id: 'DEMO_SCHEDULED', title: 'Demo Scheduled', dotClass: 'bg-amber-500' },
  { id: 'COUNSELED', title: 'Counseled', dotClass: 'bg-amber-600' },
  { id: 'ADMISSION_PENDING', title: 'Admission Pending', dotClass: 'bg-emerald-500' },
] as const;

const COLUMN_TITLE_MAP = new Map<string, string>(
  STATUS_COLUMNS.map((col) => [col.id, col.title])
);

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

function AdmissionsSkeleton() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-live="polite" aria-busy="true">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-7 w-52" />
          <Skeleton className="h-4 w-72" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-9 w-28 rounded-md" />
          <Skeleton className="h-9 w-28 rounded-md" />
          <Skeleton className="h-9 w-28 rounded-md" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="mt-3 h-7 w-16" />
            <Skeleton className="mt-2 h-3 w-32" />
          </div>
        ))}
      </div>

      <Skeleton className="h-14 w-full rounded-xl" />

      <div className="flex gap-4 overflow-x-auto pb-2">
        {Array.from({ length: 5 }).map((_, idx) => (
          <div key={idx} className="w-[300px] shrink-0 rounded-xl border border-border bg-card p-3.5">
            <Skeleton className="mb-3 h-5 w-32" />
            <div className="space-y-3">
              <Skeleton className="h-24 w-full rounded-xl" />
              <Skeleton className="h-24 w-full rounded-xl" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function AdmissionsCRMPage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);

  const [selectedLead, setSelectedLead] = useState<LeadRecord | null>(null);
  const [followUpNotes, setFollowUpNotes] = useState('');
  const [contactMethod, setContactMethod] = useState('PHONE');
  const [isNewLeadOpen, setIsNewLeadOpen] = useState(false);
  const [newLead, setNewLead] = useState({ name: '', phone: '', email: '', source: '' });
  const [isListView, setIsListView] = useState(false);

  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [pendingLeadIds, setPendingLeadIds] = useState<Record<string, boolean>>({});

  const queryFilters = useMemo(() => {
    const next: Record<string, string> = {};
    if (searchInput.trim()) next.search = searchInput.trim();
    if (statusFilter !== 'ALL') next.status = statusFilter;
    return next;
  }, [searchInput, statusFilter]);

  const {
    data: leads = [],
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery<LeadRecord[]>({
    queryKey: ['leads', activeBranchId, queryFilters],
    queryFn: async ({ signal }) => {
      const res = await apiClient.get<LeadRecord[]>('/admissions/leads', {
        params: { branchId: activeBranchId, ...queryFilters },
        signal,
      });
      return res.data;
    },
    enabled: !!activeBranchId,
    placeholderData: keepPreviousData,
  });

  // Unfiltered branch summary for accurate funnel KPI cards regardless of active filter
  const { data: allBranchLeads = [] } = useQuery<LeadRecord[]>({
    queryKey: ['leads', activeBranchId],
    queryFn: async ({ signal }) => {
      const res = await apiClient.get<LeadRecord[]>('/admissions/leads', {
        params: { branchId: activeBranchId },
        signal,
      });
      return res.data;
    },
    enabled: !!activeBranchId,
  });

  const sourceOptions = useMemo(() => {
    const unique = new Set<string>();
    const sourceList = allBranchLeads.length > 0 ? allBranchLeads : leads;
    sourceList.forEach((lead) => {
      if (lead.source?.trim()) unique.add(lead.source.trim());
    });
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [allBranchLeads, leads]);

  const visibleLeads = useMemo(() => {
    if (sourceFilter === 'ALL') return leads;
    return leads.filter((lead) => (lead.source?.trim() || 'Direct') === sourceFilter);
  }, [leads, sourceFilter]);

  const kpiStats = useMemo(() => {
    const base = allBranchLeads.length > 0 ? allBranchLeads : leads;
    const total = base.length;
    const newAndContacted = base.filter(
      (l) => l.status === 'NEW' || l.status === 'CONTACTED'
    ).length;
    const followUpsDue = base.filter((l) => {
      if (l.status === 'CONVERTED' || l.status === 'LOST') return false;
      if (!l.followUps?.length) return true;
      return l.followUps.some(
        (f) => f.nextFollowUpDate && new Date(f.nextFollowUpDate).getTime() <= Date.now()
      );
    }).length;
    const converted = base.filter((l) => l.status === 'CONVERTED').length;
    const conversionRate = total > 0 ? ((converted / total) * 100).toFixed(1) : '0.0';
    return { total, newAndContacted, followUpsDue, converted, conversionRate };
  }, [allBranchLeads, leads]);

  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      await apiClient.patch(`/admissions/leads/${id}/status`, { status });
    },
    onMutate: async (newLeadStatus) => {
      setPendingLeadIds((prev) => ({ ...prev, [newLeadStatus.id]: true }));
      await queryClient.cancelQueries({ queryKey: ['leads'] });

      const previousQueries = queryClient.getQueriesData<LeadRecord[]>({
        queryKey: ['leads'],
      });
      const movedLead = previousQueries
        .flatMap(([, entries]) => entries ?? [])
        .find((lead) => lead.id === newLeadStatus.id);

      const optimisticUpdatedAt = new Date().toISOString();
      queryClient.setQueriesData<LeadRecord[]>(
        { queryKey: ['leads'] },
        (old) =>
          old?.map((lead) =>
            lead.id === newLeadStatus.id
              ? { ...lead, status: newLeadStatus.status, updatedAt: optimisticUpdatedAt }
              : lead
          )
      );

      return {
        previousQueries,
        leadName: movedLead?.name ?? 'Lead',
      };
    },
    onError: (err: unknown, _newLeadStatus, context) => {
      if (context?.previousQueries) {
        for (const [key, data] of context.previousQueries) {
          queryClient.setQueryData(key, data);
        }
      }
      toast.error(
        `Could not move lead: ${getApiErrorMessage(err, 'Unable to update stage right now.')}`
      );
    },
    onSuccess: (_data, variables, context) => {
      const stageTitle = COLUMN_TITLE_MAP.get(variables.status) ?? variables.status;
      const leadName = context?.leadName ?? 'Lead';
      toast.success(`Moved ${leadName} to ${stageTitle}.`);
    },
    onSettled: (_data, _error, variables) => {
      setPendingLeadIds((prev) => {
        const next = { ...prev };
        delete next[variables.id];
        return next;
      });
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] });
      queryClient.invalidateQueries({ queryKey: ['reports', 'kpis'] });
    },
  });

  const createLeadMutation = useMutation({
    mutationFn: async (lead: typeof newLead) => {
      const payload = {
        ...lead,
        email: lead.email.trim() ? lead.email.trim() : undefined,
        source: lead.source.trim() ? lead.source.trim() : undefined,
      };
      await apiClient.post('/admissions/leads', payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads', activeBranchId] });
      setIsNewLeadOpen(false);
      setNewLead({ name: '', phone: '', email: '', source: '' });
      toast.success('Lead created.');
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to create lead. Please check the inputs.'));
    },
  });

  const logFollowUpMutation = useMutation({
    mutationFn: async ({ id, notes, method }: { id: string; notes: string; method: string }) => {
      await apiClient.post(`/admissions/leads/${id}/follow-up`, {
        notes,
        contactMethod: method,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leads', activeBranchId] });
      setSelectedLead(null);
      setFollowUpNotes('');
      toast.success('Follow-up note logged.');
    },
    onError: (error: unknown) => {
      toast.error(getApiErrorMessage(error, 'Failed to log follow-up note.'));
    },
  });

  const onDragEnd = (result: DropResult) => {
    if (!result.destination) return;
    const { source, destination, draggableId } = result;

    if (destination.droppableId === 'CONVERTED') {
      toast.error('Please use the "Enroll Student" button to convert a lead.');
      return;
    }

    if (source.droppableId !== destination.droppableId) {
      updateStatusMutation.mutate({
        id: draggableId,
        status: destination.droppableId,
      });
    }
  };

  const handleOpenEnrollment = (lead: LeadRecord) => {
    const params = new URLSearchParams({
      leadId: lead.id,
      name: lead.name,
      phone: lead.phone,
      email: lead.email || '',
    });
    router.push(`/students/new?${params.toString()}`);
  };

  const getLeadsByStatus = (status: string) =>
    visibleLeads.filter((lead) => lead.status === status);

  const hasActiveFilters =
    Boolean(searchInput.trim()) || statusFilter !== 'ALL' || sourceFilter !== 'ALL';

  const clearFilters = () => {
    setSearchInput('');
    setStatusFilter('ALL');
    setSourceFilter('ALL');
  };

  if (isLoading) {
    return <AdmissionsSkeleton />;
  }

  if (isError) {
    return (
      <ErrorState
        title="Failed to load admissions pipeline"
        description="Unable to retrieve branch leads right now."
        onRetry={refetch}
      />
    );
  }

  const selectedLeadFollowUps = selectedLead?.followUps
    ? [...selectedLead.followUps].sort((a, b) => {
        const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return tB - tA;
      })
    : [];

  return (
    <div className="page-enter flex flex-col gap-6">
      {/* ── PAGE HEADER ── */}
      <PageHeader
        title="Admissions Pipeline"
        description="Track prospective inquiries from initial contact through enrollment conversion."
      >
        <div className="flex flex-wrap items-center gap-2">
          {isFetching && !isLoading && (
            <Loader2
              className="h-4 w-4 animate-spin text-muted-foreground"
              aria-label="Refreshing admissions pipeline"
            />
          )}
          <Button variant="outline" size="sm" asChild>
            <Link href="/admissions/performance">
              <BarChart3 className="h-4 w-4 text-primary" aria-hidden="true" />
              Analytics
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsListView((prev) => !prev)}
          >
            {isListView ? (
              <>
                <Kanban className="h-4 w-4 text-primary" aria-hidden="true" />
                Board View
              </>
            ) : (
              <>
                <List className="h-4 w-4 text-primary" aria-hidden="true" />
                List View
              </>
            )}
          </Button>

          <Dialog open={isNewLeadOpen} onOpenChange={setIsNewLeadOpen}>
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus className="h-4 w-4" aria-hidden="true" />
                New Lead
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Create New Lead</DialogTitle>
                <DialogDescription>
                  Add a prospective student inquiry to the branch counseling pipeline.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 pt-2">
                <div className="space-y-2">
                  <Label htmlFor="lead-name">
                    Name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="lead-name"
                    placeholder="e.g. Aarav Verma"
                    value={newLead.name}
                    onChange={(e) => setNewLead({ ...newLead, name: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lead-phone">
                    Phone <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="lead-phone"
                    placeholder="+91 9876543210"
                    value={newLead.phone}
                    onChange={(e) => setNewLead({ ...newLead, phone: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lead-email">Email (optional)</Label>
                  <Input
                    id="lead-email"
                    type="email"
                    placeholder="prospect@example.com"
                    value={newLead.email}
                    onChange={(e) => setNewLead({ ...newLead, email: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lead-source">Source (optional)</Label>
                  <Input
                    id="lead-source"
                    placeholder="e.g. Website, Referral, Walk-in"
                    value={newLead.source}
                    onChange={(e) => setNewLead({ ...newLead, source: e.target.value })}
                  />
                </div>
              </div>
              <DialogFooter className="pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsNewLeadOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={() => createLeadMutation.mutate(newLead)}
                  disabled={!newLead.name.trim() || !newLead.phone.trim() || createLeadMutation.isPending}
                  isLoading={createLeadMutation.isPending}
                >
                  {createLeadMutation.isPending ? 'Creating Lead…' : 'Create Lead'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </PageHeader>

      {/* ── FUNNEL KPI STRIP ── */}
      <section aria-label="Admissions funnel metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: 'Total Leads',
            value: kpiStats.total.toLocaleString('en-IN'),
            hint: 'All active & historical inquiries',
            icon: Users,
            accent: 'border-primary/20 bg-primary-subtle text-primary',
          },
          {
            label: 'New & Contacted',
            value: kpiStats.newAndContacted.toLocaleString('en-IN'),
            hint: 'Top-of-funnel inquiries',
            icon: UserPlus,
            accent: 'border-info/20 bg-info-subtle text-info',
          },
          {
            label: 'Follow-Ups Due',
            value: kpiStats.followUpsDue.toLocaleString('en-IN'),
            hint: 'Needs outreach or touchpoint',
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
            <CardContent className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-muted-foreground">{label}</p>
                  <p className="numeric mt-2 text-2xl font-semibold tracking-tight text-foreground">
                    {value}
                  </p>
                  <p className="numeric mt-1 text-xs text-muted-foreground">{hint}</p>
                </div>
                <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border', accent)}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </section>

      {/* ── MODERN FILTER & STAGE BAR ── */}
      <section
        aria-label="Admissions filters"
        className="space-y-3 rounded-xl border border-border bg-card p-3.5 shadow-xs sm:p-4"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              placeholder="Search leads by name, email, or phone…"
              aria-label="Search leads"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger aria-label="Filter by status" className="w-full sm:w-[175px]">
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Statuses</SelectItem>
                {STATUS_COLUMNS.map((col) => (
                  <SelectItem key={col.id} value={col.id}>
                    {col.title}
                  </SelectItem>
                ))}
                <SelectItem value="CONVERTED">Converted</SelectItem>
              </SelectContent>
            </Select>

            <Select value={sourceFilter} onValueChange={setSourceFilter}>
              <SelectTrigger aria-label="Filter by source" className="w-full sm:w-[165px]">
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
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </Button>
            )}
          </div>
        </div>

        {/* Quick Status Pill Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-3">
          <button
            type="button"
            onClick={() => setStatusFilter('ALL')}
            className={cn(
              'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
              statusFilter === 'ALL'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            All stages
          </button>
          {STATUS_COLUMNS.map((col) => (
            <button
              key={col.id}
              type="button"
              onClick={() => setStatusFilter(col.id)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                statusFilter === col.id
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  statusFilter === col.id ? 'bg-primary-foreground' : col.dotClass
                )}
                aria-hidden="true"
              />
              {col.title}
            </button>
          ))}
        </div>
      </section>

      {/* ── PIPELINE BOARD / LIST VIEW ── */}
      <div className="min-w-0 overflow-x-auto pb-2">
        {isListView ? (
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
            <Table className="data-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Lead</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last Follow-Up</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleLeads.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-28 text-center text-muted-foreground">
                      No leads match the current filters.
                    </TableCell>
                  </TableRow>
                ) : (
                  visibleLeads.map((lead) => {
                    const lastTouch = getLatestFollowUp(lead);
                    return (
                      <TableRow key={lead.id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Avatar className="h-8 w-8 rounded-lg border border-border">
                              <AvatarFallback className="rounded-lg bg-primary-subtle text-xs font-semibold text-primary">
                                {getInitials(lead.name)}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <p className="truncate font-medium text-foreground">{lead.name}</p>
                              <p className="truncate text-xs text-muted-foreground">
                                {lead.email || 'No email'}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="numeric whitespace-nowrap">{lead.phone}</TableCell>
                        <TableCell>
                          {lead.source ? (
                            <Badge variant="outline">{lead.source}</Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">Direct</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge status={lead.status} />
                            {lead.status !== 'CONVERTED' && (
                              <Select
                                value={lead.status}
                                disabled={Boolean(pendingLeadIds[lead.id])}
                                onValueChange={(nextStatus) => {
                                  if (nextStatus !== lead.status) {
                                    updateStatusMutation.mutate({ id: lead.id, status: nextStatus });
                                  }
                                }}
                              >
                                <SelectTrigger
                                  aria-label={`Change stage for ${lead.name}`}
                                  className="h-7 w-[140px] text-xs"
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {STATUS_COLUMNS.map((col) => (
                                    <SelectItem key={col.id} value={col.id}>
                                      {col.title}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                            {pendingLeadIds[lead.id] && (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin text-primary"
                                aria-label={`Syncing stage for ${lead.name}`}
                              />
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="max-w-[14rem]">
                            <p className="truncate text-xs text-foreground">
                              {lastTouch?.notes || 'No follow-up logged'}
                            </p>
                            <time
                              className="numeric text-[11px] text-muted-foreground"
                              dateTime={lastTouch?.createdAt ?? lead.createdAt}
                            >
                              {format(
                                new Date(lastTouch?.createdAt ?? lead.createdAt),
                                'dd MMM yyyy'
                              )}
                            </time>
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {lead.status === 'ADMISSION_PENDING' && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 border-primary/30 text-xs text-primary hover:bg-primary-subtle"
                                onClick={() => handleOpenEnrollment(lead)}
                              >
                                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                Convert
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Manage ${lead.name}`}
                              onClick={() => {
                                setSelectedLead(lead);
                                setFollowUpNotes('');
                              }}
                            >
                              <MoreVertical className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        ) : (
          <DragDropContext onDragEnd={onDragEnd}>
            <div className="flex min-h-[520px] min-w-max gap-4 pb-2">
              {STATUS_COLUMNS.map((column) => {
                const colLeads = getLeadsByStatus(column.id);
                return (
                  <div
                    key={column.id}
                    className="flex w-[308px] shrink-0 flex-col rounded-xl border border-border bg-muted/45 p-3"
                  >
                    <div className="mb-3 flex items-center justify-between px-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={cn('h-2 w-2 rounded-full', column.dotClass)}
                          aria-hidden="true"
                        />
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                          {column.title}
                        </h3>
                      </div>
                      <Badge variant="secondary" className="numeric">
                        {colLeads.length}
                      </Badge>
                    </div>

                    <Droppable droppableId={column.id}>
                      {(provided, snapshot) => (
                        <div
                          ref={provided.innerRef}
                          {...provided.droppableProps}
                          className={cn(
                            'flex-1 space-y-2.5 overflow-y-auto rounded-lg p-1 transition-colors',
                            snapshot.isDraggingOver && 'bg-primary-subtle/50'
                          )}
                        >
                          {colLeads.map((lead, index) => {
                            const lastTouch = getLatestFollowUp(lead);
                            return (
                              <Draggable key={lead.id} draggableId={lead.id} index={index}>
                                {(dragProvided, dragSnapshot) => (
                                  <div
                                    ref={dragProvided.innerRef}
                                    {...dragProvided.draggableProps}
                                    {...dragProvided.dragHandleProps}
                                    style={{ ...dragProvided.draggableProps.style }}
                                  >
                                    <Card
                                      variant="interactive"
                                      className={cn(
                                        'border-border/80 bg-card transition-shadow',
                                        dragSnapshot.isDragging && 'shadow-lg ring-2 ring-primary'
                                      )}
                                    >
                                      <CardContent className="p-3.5">
                                        {/* Preserve flex justify-between items-start for Playwright E2E selector */}
                                        <div className="flex justify-between items-start gap-2">
                                          <div className="flex min-w-0 items-center gap-2.5">
                                            <Avatar className="h-8 w-8 shrink-0 rounded-lg border border-border">
                                              <AvatarFallback className="rounded-lg bg-primary-subtle text-xs font-semibold text-primary">
                                                {getInitials(lead.name)}
                                              </AvatarFallback>
                                            </Avatar>
                                            <div className="min-w-0">
                                              <p className="truncate text-sm font-semibold text-foreground">
                                                {lead.name}
                                              </p>
                                              <p className="numeric truncate text-xs text-muted-foreground">
                                                {lead.phone}
                                              </p>
                                            </div>
                                          </div>

                                          <Button
                                            variant="ghost"
                                            size="icon-sm"
                                            className="-mr-1 shrink-0"
                                            aria-label={`Open actions for ${lead.name}`}
                                            onClick={() => {
                                              setSelectedLead(lead);
                                              setFollowUpNotes('');
                                            }}
                                          >
                                            <MoreVertical className="h-4 w-4" aria-hidden="true" />
                                          </Button>
                                        </div>

                                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                          {pendingLeadIds[lead.id] && (
                                            <Badge
                                              variant="outline"
                                              className="gap-1 border-primary/30 bg-primary-subtle/60 text-[10px] text-primary"
                                            >
                                              <Loader2 className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
                                              Syncing
                                            </Badge>
                                          )}
                                          {lead.source && (
                                            <Badge variant="outline" className="text-[10px]">
                                              {lead.source}
                                            </Badge>
                                          )}
                                          {lead.email && (
                                            <span className="inline-flex max-w-[11rem] items-center gap-1 truncate text-[11px] text-muted-foreground">
                                              <Mail className="h-3 w-3 shrink-0" aria-hidden="true" />
                                              <span className="truncate">{lead.email}</span>
                                            </span>
                                          )}
                                        </div>

                                        {lastTouch ? (
                                          <div className="mt-3 rounded-lg border border-border/70 bg-muted/40 p-2 text-[11px] text-muted-foreground">
                                            <p className="line-clamp-2 text-foreground/90">
                                              {lastTouch.notes}
                                            </p>
                                            {lastTouch.createdAt && (
                                              <span className="numeric mt-1 block text-[10px] text-muted-foreground">
                                                {format(new Date(lastTouch.createdAt), 'dd MMM, HH:mm')}
                                              </span>
                                            )}
                                          </div>
                                        ) : (
                                          <div className="mt-3 flex items-center justify-between border-t border-border/70 pt-2 text-[11px] text-muted-foreground">
                                            <span>No touchpoint yet</span>
                                            <span className="numeric">
                                              {format(new Date(lead.createdAt), 'dd MMM')}
                                            </span>
                                          </div>
                                        )}
                                      </CardContent>
                                    </Card>
                                  </div>
                                )}
                              </Draggable>
                            );
                          })}
                          {provided.placeholder}
                        </div>
                      )}
                    </Droppable>
                  </div>
                );
              })}
            </div>
          </DragDropContext>
        )}
      </div>

      {/* ── SHARED LEAD FOLLOW-UP & CONVERSION DIALOG ── */}
      <Dialog
        open={Boolean(selectedLead)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedLead(null);
            setFollowUpNotes('');
          }
        }}
      >
        {selectedLead && (
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <div className="flex items-center gap-3">
                <Avatar className="h-10 w-10 rounded-xl border border-border">
                  <AvatarFallback className="rounded-xl bg-primary-subtle text-sm font-semibold text-primary">
                    {getInitials(selectedLead.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 text-left">
                  <DialogTitle className="truncate">
                    Follow-up: {selectedLead.name}
                  </DialogTitle>
                  <DialogDescription className="flex flex-wrap items-center gap-2 pt-0.5">
                    <span className="numeric inline-flex items-center gap-1">
                      <Phone className="h-3 w-3" aria-hidden="true" />
                      {selectedLead.phone}
                    </span>
                    <span>·</span>
                    <span>
                      {COLUMN_TITLE_MAP.get(selectedLead.status) ?? selectedLead.status}
                    </span>
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-4 pt-1">
              {/* Recent Follow-Up History */}
              {selectedLeadFollowUps.length > 0 && (
                <div className="space-y-2 rounded-xl border border-border bg-muted/40 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Recent follow-up history
                  </p>
                  <ul className="max-h-36 space-y-2 overflow-y-auto pr-1">
                    {selectedLeadFollowUps.map((item) => (
                      <li
                        key={item.id}
                        className="rounded-lg border border-border/70 bg-card px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <Badge variant="outline" className="text-[10px]">
                            {item.contactMethod}
                          </Badge>
                          {item.createdAt && (
                            <time
                              className="numeric text-[10px] text-muted-foreground"
                              dateTime={item.createdAt}
                            >
                              {format(new Date(item.createdAt), 'dd MMM yyyy, HH:mm')}
                            </time>
                          )}
                        </div>
                        <p className="mt-1.5 leading-relaxed text-foreground">{item.notes}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="followup-method">Contact Method</Label>
                <Select value={contactMethod} onValueChange={setContactMethod}>
                  <SelectTrigger id="followup-method">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PHONE">Phone Call</SelectItem>
                    <SelectItem value="EMAIL">Email</SelectItem>
                    <SelectItem value="IN_PERSON">In Person</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="followup-notes">Notes</Label>
                <Textarea
                  id="followup-notes"
                  placeholder="Summarize counseling conversation, fee discussion, or next steps…"
                  value={followUpNotes}
                  onChange={(e) => setFollowUpNotes(e.target.value)}
                  rows={4}
                />
              </div>
            </div>

            <DialogFooter className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                {selectedLead.status === 'ADMISSION_PENDING' && (
                  <Button
                    type="button"
                    variant="success"
                    onClick={() => handleOpenEnrollment(selectedLead)}
                    className="w-full sm:w-auto"
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    Enroll Student
                  </Button>
                )}
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSelectedLead(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={!followUpNotes.trim() || logFollowUpMutation.isPending}
                  isLoading={logFollowUpMutation.isPending}
                  onClick={() =>
                    logFollowUpMutation.mutate({
                      id: selectedLead.id,
                      notes: followUpNotes.trim(),
                      method: contactMethod,
                    })
                  }
                >
                  <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
                  {logFollowUpMutation.isPending ? 'Saving Follow-up…' : 'Save Follow-up'}
                </Button>
              </div>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
