'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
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
  Sparkles,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAcademicSessions } from '@/lib/hooks/use-academic-sessions';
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
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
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
  batchId?: string | null;
  sessionId?: string | null;
  batch?: { id: string; name: string } | null;
  session?: { id: string; name: string; isCurrent?: boolean } | null;
  createdAt: string;
  updatedAt?: string;
  assignedCounselor?: { id: string; email?: string | null } | null;
  followUps?: LeadFollowUp[];
}

interface BatchOptionRecord {
  id: string;
  name: string;
  sessionId?: string | null;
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

const PHONE_VALIDATION = z
  .string()
  .trim()
  .refine(
    (v) => /^[0-9+\-()\s]{7,20}$/.test(v) && v.replace(/\D/g, '').length >= 10,
    'Enter a valid phone number with at least 10 digits',
  );

const leadFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 non-whitespace characters')
    .max(100, 'Full name cannot exceed 100 characters'),
  phone: PHONE_VALIDATION,
  sessionId: z.string().uuid('Please select an academic session'),
  batchId: z.string().optional(),
  source: z
    .string()
    .trim()
    .min(2, 'Lead source is required (e.g. Walk-in, Referral)')
    .max(50, 'Source cannot exceed 50 characters'),
  email: z
    .string()
    .trim()
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Please enter a valid email address')
    .optional(),
  notes: z
    .string()
    .trim()
    .max(500, 'Initial note must be under 500 characters')
    .optional(),
});

type LeadFormValues = z.infer<typeof leadFormSchema>;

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

  const { data: batches = [] } = useQuery<BatchOptionRecord[]>({
    queryKey: ['batches', effectiveBranchId],
    queryFn: async () => {
      const { data } = await apiClient.get<BatchOptionRecord[]>('/operations/batches');
      return Array.isArray(data) ? data : [];
    },
    enabled: Boolean(effectiveBranchId),
    staleTime: 5 * 60 * 1000,
  });

  const [followUpLead, setFollowUpLead] = useState<LeadRecord | null>(null);
  const [followUpNotes, setFollowUpNotes] = useState('');
  const [followUpNotesError, setFollowUpNotesError] = useState('');
  const [contactMethod, setContactMethod] = useState('PHONE');

  const [isNewLeadOpen, setIsNewLeadOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<LeadRecord | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [sessionFilter, setSessionFilter] = useState<string>('ALL');
  const [batchFilter, setBatchFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [pendingLeadIds, setPendingLeadIds] = useState<Record<string, boolean>>({});

  const createForm = useForm<LeadFormValues>({
    resolver: zodResolver(leadFormSchema),
    mode: 'onBlur',
    defaultValues: {
      name: '',
      phone: '',
      sessionId: currentSession?.id ?? '',
      batchId: '',
      source: 'Walk-in',
      email: '',
      notes: '',
    },
  });

  const editForm = useForm<LeadFormValues>({
    resolver: zodResolver(leadFormSchema),
    mode: 'onBlur',
    defaultValues: {
      name: '',
      phone: '',
      sessionId: '',
      batchId: '',
      source: 'Walk-in',
      email: '',
      notes: '',
    },
  });

  const watchedCreateSessionId = useWatch({ control: createForm.control, name: 'sessionId' });
  const watchedEditSessionId = useWatch({ control: editForm.control, name: 'sessionId' });

  const filterBatches = useMemo(() => {
    if (sessionFilter === 'ALL') return batches;
    return batches.filter((b) => !b.sessionId || b.sessionId === sessionFilter);
  }, [batches, sessionFilter]);

  const createModalBatches = useMemo(() => {
    if (!watchedCreateSessionId) return batches;
    return batches.filter((b) => !b.sessionId || b.sessionId === watchedCreateSessionId);
  }, [batches, watchedCreateSessionId]);

  const editModalBatches = useMemo(() => {
    if (!watchedEditSessionId) return batches;
    return batches.filter((b) => !b.sessionId || b.sessionId === watchedEditSessionId);
  }, [batches, watchedEditSessionId]);

  useEffect(() => {
    if (currentSession?.id && !createForm.getValues('sessionId')) {
      createForm.setValue('sessionId', currentSession.id);
    }
  }, [currentSession?.id, createForm]);

  const queryParams = useMemo(() => {
    const next: Record<string, string> = {};
    if (searchInput.trim()) next.search = searchInput.trim();
    if (statusFilter !== 'ALL' && statusFilter !== 'FOLLOW_UP') next.status = statusFilter;
    if (sessionFilter !== 'ALL') next.sessionId = sessionFilter;
    if (batchFilter !== 'ALL') next.batchId = batchFilter;
    return next;
  }, [searchInput, statusFilter, sessionFilter, batchFilter]);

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

  const createLeadMutation = useMutation({
    mutationFn: async (values: LeadFormValues) => {
      const cleanBatchId =
        values.batchId && values.batchId !== '__NONE__' ? values.batchId : undefined;
      const { data: created } = await apiClient.post<LeadRecord>('/admissions/leads', {
        name: values.name.trim(),
        phone: values.phone.trim(),
        sessionId: values.sessionId,
        ...(cleanBatchId ? { batchId: cleanBatchId } : {}),
        source: values.source.trim(),
        email: values.email?.trim() ? values.email.trim() : undefined,
      });

      if (values.notes?.trim() && created?.id) {
        await apiClient.post(`/admissions/leads/${created.id}/follow-up`, {
          contactMethod: 'IN_PERSON',
          notes: values.notes.trim(),
        });
      }
      return created;
    },
    onSuccess: (created) => {
      invalidateLeadsAndDashboard();
      setIsNewLeadOpen(false);
      createForm.reset({
        name: '',
        phone: '',
        sessionId: currentSession?.id ?? '',
        batchId: '',
        source: 'Walk-in',
        email: '',
        notes: '',
      });
      toast.success(`Lead "${created?.name || 'New Lead'}" created`);
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to create lead. Please check the form fields.'));
    },
  });

  const updateLeadMutation = useMutation({
    mutationFn: async ({ id, values }: { id: string; values: LeadFormValues }) => {
      const cleanBatchId =
        values.batchId && values.batchId !== '__NONE__' ? values.batchId : undefined;
      const { data } = await apiClient.patch<LeadRecord>(`/admissions/leads/${id}`, {
        name: values.name.trim(),
        phone: values.phone.trim(),
        sessionId: values.sessionId,
        ...(cleanBatchId ? { batchId: cleanBatchId } : {}),
        source: values.source.trim(),
        email: values.email?.trim() ? values.email.trim() : undefined,
      });
      return data;
    },
    onSuccess: (updated) => {
      invalidateLeadsAndDashboard();
      setEditingLead(null);
      toast.success(`Updated lead "${updated?.name || 'Lead'}"`);
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to update lead details.'));
    },
  });

  const logFollowUpMutation = useMutation({
    mutationFn: async ({
      id,
      notes,
      method,
    }: {
      id: string;
      notes: string;
      method: string;
    }) => {
      await apiClient.post(`/admissions/leads/${id}/follow-up`, {
        notes,
        contactMethod: method,
      });
    },
    onSuccess: () => {
      invalidateLeadsAndDashboard();
      setFollowUpLead(null);
      setFollowUpNotes('');
      setFollowUpNotesError('');
      toast.success('Follow-up logged');
    },
    onError: (err: unknown) => {
      toast.error(getApiErrorMessage(err, 'Failed to log follow-up note.'));
    },
  });

  const handleOpenCreateModal = () => {
    const defaultSessionId = currentSession?.id ?? activeSessions[0]?.id ?? '';
    createForm.reset({
      name: '',
      phone: '',
      sessionId: defaultSessionId,
      batchId: '',
      source: 'Walk-in',
      email: '',
      notes: '',
    });
    setIsNewLeadOpen(true);
  };

  const handleOpenEditModal = (lead: LeadRecord) => {
    setEditingLead(lead);
    editForm.reset({
      name: lead.name,
      phone: lead.phone,
      sessionId: lead.sessionId || lead.session?.id || currentSession?.id || '',
      batchId: lead.batchId || lead.batch?.id || '',
      source: lead.source || 'Walk-in',
      email: lead.email || '',
      notes: '',
    });
  };

  const handleOpenEnrollment = (lead: LeadRecord) => {
    const params = new URLSearchParams({
      leadId: lead.id,
      name: lead.name,
      phone: lead.phone,
      email: lead.email || '',
    });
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

  const followUpHistory = followUpLead?.followUps
    ? [...followUpLead.followUps].sort((a, b) => {
        const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return tB - tA;
      })
    : [];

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
                placeholder="Search by lead name, phone, or email…"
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
                          <p className="numeric text-xs text-muted-foreground">{lead.phone}</p>
                          {lead.email && (
                            <p className="truncate text-[11px] text-muted-foreground">{lead.email}</p>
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
                        onClick={() => {
                          setFollowUpLead(lead);
                          setFollowUpNotes('');
                          setFollowUpNotesError('');
                        }}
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
                            {lastTouch ? (
                              <p className="line-clamp-1 text-xs text-muted-foreground">
                                {lastTouch.notes}
                              </p>
                            ) : (
                              <p className="text-xs text-muted-foreground">No follow-ups logged</p>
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
                            onClick={() => {
                              setFollowUpLead(lead);
                              setFollowUpNotes('');
                              setFollowUpNotesError('');
                            }}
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

      {/* Create New Lead Modal */}
      <Dialog open={isNewLeadOpen} onOpenChange={setIsNewLeadOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Create New Lead</DialogTitle>
            <DialogDescription>
              Capture an inquiry with its academic session and target batch.
            </DialogDescription>
          </DialogHeader>
          <Form {...createForm}>
            <form
              onSubmit={createForm.handleSubmit((values) => createLeadMutation.mutate(values))}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  control={createForm.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Full Name <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. Aarav Verma" autoFocus {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={createForm.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Phone Number <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <Input placeholder="+91 9876543210" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  control={createForm.control}
                  name="sessionId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Academic Session <span className="text-destructive">*</span>
                      </FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={(val) => {
                          field.onChange(val);
                          createForm.setValue('batchId', '');
                        }}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select session" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {activeSessions.map((session) => (
                            <SelectItem key={session.id} value={session.id}>
                              {session.name} {session.isCurrent ? '(Current)' : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={createForm.control}
                  name="batchId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Target Batch (Optional)</FormLabel>
                      <Select
                        value={field.value || '__NONE__'}
                        onValueChange={(val) => field.onChange(val === '__NONE__' ? '' : val)}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select target batch" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="__NONE__">Undecided / Any Batch</SelectItem>
                          {createModalBatches.map((batch) => (
                            <SelectItem key={batch.id} value={batch.id}>
                              {batch.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  control={createForm.control}
                  name="source"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Lead Source <span className="text-destructive">*</span>
                      </FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select source" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {sourceOptions.map((src) => (
                            <SelectItem key={src} value={src}>
                              {src}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={createForm.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email (optional)</FormLabel>
                      <FormControl>
                        <Input type="email" placeholder="student@example.com" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={createForm.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Initial Notes (optional)</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Counselor notes from inquiry call or walk-in visit…"
                        rows={2}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsNewLeadOpen(false)}
                  disabled={createLeadMutation.isPending}
                >
                  Cancel
                </Button>
                <Button type="submit" isLoading={createLeadMutation.isPending}>
                  {createLeadMutation.isPending ? 'Creating Lead…' : 'Create Lead'}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Edit Lead Modal */}
      <Dialog
        open={Boolean(editingLead)}
        onOpenChange={(open) => {
          if (!open) setEditingLead(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Lead Details</DialogTitle>
            <DialogDescription>
              Update contact details, academic session, or target batch for{' '}
              <span className="font-medium text-foreground">{editingLead?.name}</span>.
            </DialogDescription>
          </DialogHeader>
          <Form {...editForm}>
            <form
              onSubmit={editForm.handleSubmit((values) => {
                if (!editingLead) return;
                updateLeadMutation.mutate({ id: editingLead.id, values });
              })}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  control={editForm.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Full Name <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <Input {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={editForm.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Phone Number <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <Input {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  control={editForm.control}
                  name="sessionId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Academic Session <span className="text-destructive">*</span>
                      </FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={(val) => {
                          field.onChange(val);
                          editForm.setValue('batchId', '');
                        }}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select session" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {allSessions.map((session) => (
                            <SelectItem key={session.id} value={session.id}>
                              {session.name} {session.isCurrent ? '(Current)' : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={editForm.control}
                  name="batchId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Target Batch (Optional)</FormLabel>
                      <Select
                        value={field.value || '__NONE__'}
                        onValueChange={(val) => field.onChange(val === '__NONE__' ? '' : val)}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select target batch" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="__NONE__">Undecided / Any Batch</SelectItem>
                          {editModalBatches.map((batch) => (
                            <SelectItem key={batch.id} value={batch.id}>
                              {batch.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  control={editForm.control}
                  name="source"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        Lead Source <span className="text-destructive">*</span>
                      </FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select source" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {sourceOptions.map((src) => (
                            <SelectItem key={src} value={src}>
                              {src}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={editForm.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email (optional)</FormLabel>
                      <FormControl>
                        <Input type="email" placeholder="student@example.com" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingLead(null)}
                  disabled={updateLeadMutation.isPending}
                >
                  Cancel
                </Button>
                <Button type="submit" isLoading={updateLeadMutation.isPending}>
                  {updateLeadMutation.isPending ? 'Saving Changes…' : 'Save Changes'}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Follow-Up Dialog */}
      <Dialog
        open={Boolean(followUpLead)}
        onOpenChange={(open) => {
          if (!open) {
            setFollowUpLead(null);
            setFollowUpNotes('');
            setFollowUpNotesError('');
          }
        }}
      >
        {followUpLead && (
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <div className="flex items-center gap-3">
                <Avatar className="h-10 w-10 rounded-xl border border-border">
                  <AvatarFallback className="rounded-xl bg-primary-subtle text-sm font-semibold text-primary">
                    {getInitials(followUpLead.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 text-left">
                  <DialogTitle className="truncate">Follow-up: {followUpLead.name}</DialogTitle>
                  <DialogDescription className="flex flex-wrap items-center gap-2 pt-0.5">
                    <span className="numeric inline-flex items-center gap-1">
                      <Phone className="h-3 w-3" aria-hidden="true" />
                      {followUpLead.phone}
                    </span>
                    <span>·</span>
                    <span>{LEAD_STATUS_LABEL_MAP.get(followUpLead.status) ?? followUpLead.status}</span>
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-4 pt-1">
              {followUpHistory.length > 0 && (
                <div className="space-y-2 rounded-xl border border-border bg-muted/40 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Recent follow-up history
                  </p>
                  <ul className="max-h-36 space-y-2 overflow-y-auto pr-1">
                    {followUpHistory.map((item) => (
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
                <Label htmlFor="followup-method">
                  Contact Method <span className="text-destructive">*</span>
                </Label>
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
                <Label htmlFor="followup-notes">
                  Notes <span className="text-destructive">*</span>
                </Label>
                <Textarea
                  id="followup-notes"
                  placeholder="Summarize counseling conversation, fee discussion, or next steps…"
                  value={followUpNotes}
                  onChange={(e) => {
                    setFollowUpNotes(e.target.value);
                    if (followUpNotesError && e.target.value.trim()) {
                      setFollowUpNotesError('');
                    }
                  }}
                  aria-invalid={Boolean(followUpNotesError)}
                  rows={4}
                />
                {followUpNotesError && (
                  <p className="text-[12px] font-medium text-destructive">{followUpNotesError}</p>
                )}
              </div>
            </div>

            <DialogFooter className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                {followUpLead.status !== 'CONVERTED' && followUpLead.status !== 'LOST' && (
                  <Button
                    type="button"
                    variant="success"
                    onClick={() => handleOpenEnrollment(followUpLead)}
                    className="w-full sm:w-auto"
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    Convert to Student
                  </Button>
                )}
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setFollowUpLead(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  isLoading={logFollowUpMutation.isPending}
                  onClick={() => {
                    if (!followUpNotes.trim()) {
                      setFollowUpNotesError('Please enter non-empty follow-up notes.');
                      return;
                    }
                    logFollowUpMutation.mutate({
                      id: followUpLead.id,
                      notes: followUpNotes.trim(),
                      method: contactMethod,
                    });
                  }}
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
